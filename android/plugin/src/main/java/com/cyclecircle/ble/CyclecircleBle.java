package com.cyclecircle.ble;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.bluetooth.BluetoothAdapter;
import android.bluetooth.BluetoothDevice;
import android.bluetooth.BluetoothGatt;
import android.bluetooth.BluetoothGattCallback;
import android.bluetooth.BluetoothGattCharacteristic;
import android.bluetooth.BluetoothGattDescriptor;
import android.bluetooth.BluetoothGattService;
import android.bluetooth.BluetoothManager;
import android.bluetooth.BluetoothProfile;
import android.bluetooth.le.BluetoothLeScanner;
import android.bluetooth.le.ScanCallback;
import android.bluetooth.le.ScanRecord;
import android.bluetooth.le.ScanResult;
import android.bluetooth.le.ScanSettings;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.location.LocationManager;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.os.ParcelUuid;
import android.os.SystemClock;
import android.util.Log;

import org.godotengine.godot.Godot;
import org.godotengine.godot.plugin.GodotPlugin;
import org.godotengine.godot.plugin.UsedByGodot;
import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

/**
 * Bluetooth LE voor Cyclecircle: zoekt fietsen, verbindt en leest vermogen, cadans en hartslag
 * (FTMS Indoor Bike Data, Cycling Power, Cycling Speed and Cadence, Heart Rate).
 * Godot vraagt de toestand op met getState() (JSON), zodat er geen callbacks over threads nodig zijn.
 */
@SuppressLint("MissingPermission")
public class CyclecircleBle extends GodotPlugin {
    private static final String TAG = "CyclecircleBle";
    private static final UUID CCCD = uuid16(0x2902);
    private static final UUID S_FTMS = uuid16(0x1826), S_CP = uuid16(0x1818), S_CSC = uuid16(0x1816), S_HR = uuid16(0x180D);
    private static final UUID C_BIKE = uuid16(0x2AD2), C_CPM = uuid16(0x2A63), C_CSCM = uuid16(0x2A5B), C_HRM = uuid16(0x2A37);

    private final Handler main = new Handler(Looper.getMainLooper());
    private final Map<String, JSONObject> devices = new LinkedHashMap<>();
    private final ArrayDeque<BluetoothGattDescriptor> cccdQueue = new ArrayDeque<>();
    private final List<String> logLines = new ArrayList<>();

    private BluetoothAdapter adapter;
    private BluetoothLeScanner scanner;
    private BluetoothGatt gatt;
    private String targetAddress = null;
    private String deviceName = "";
    private boolean wantScan = false, scanning = false, wantConnected = false;
    private String st = "idle", msg = "";
    private String source = "";

    private volatile double power = 0, cadence = 0;
    private volatile int hr = 0;
    private volatile long pAt = 0, cAt = 0, hrAt = 0;
    private int lastRev = -1, lastT = -1;
    private int retries = 0;
    private long lastCrankAt = 0;

    private static UUID uuid16(int v) {
        return UUID.fromString(String.format("0000%04x-0000-1000-8000-00805f9b34fb", v));
    }

    public CyclecircleBle(Godot godot) {
        super(godot);
    }

    @Override
    public String getPluginName() {
        return "CyclecircleBle";
    }

    private synchronized void log(String s) {
        Log.i(TAG, s);
        logLines.add(s);
        if (logLines.size() > 30) logLines.remove(0);
    }

    private synchronized void setState(String s, String m) {
        st = s;
        msg = m;
        log(s + ": " + m);
    }

    // ---------- rechten ----------
    private String[] neededPermissions() {
        if (Build.VERSION.SDK_INT >= 31) {
            return new String[]{Manifest.permission.BLUETOOTH_SCAN, Manifest.permission.BLUETOOTH_CONNECT};
        }
        return new String[]{Manifest.permission.ACCESS_FINE_LOCATION};
    }

    private boolean hasPermissions() {
        Activity a = getActivity();
        if (a == null) return false;
        for (String p : neededPermissions()) {
            if (a.checkSelfPermission(p) != PackageManager.PERMISSION_GRANTED) return false;
        }
        return true;
    }

    private boolean ensureReady() {
        Activity a = getActivity();
        if (a == null) return false;
        if (!hasPermissions()) {
            a.runOnUiThread(() -> a.requestPermissions(neededPermissions(), 4711));
            setState("permission", "Geef Cyclecircle toestemming voor 'Apparaten in de buurt'.");
            return false;
        }
        if (adapter == null) {
            BluetoothManager bm = (BluetoothManager) a.getSystemService(Context.BLUETOOTH_SERVICE);
            adapter = bm != null ? bm.getAdapter() : null;
        }
        if (adapter == null) {
            setState("error", "Deze tablet heeft geen Bluetooth.");
            return false;
        }
        if (Build.VERSION.SDK_INT < 31) {
            try {
                LocationManager lm = (LocationManager) a.getSystemService(Context.LOCATION_SERVICE);
                boolean on = lm != null && (Build.VERSION.SDK_INT >= 28 ? lm.isLocationEnabled() : lm.isProviderEnabled(LocationManager.GPS_PROVIDER) || lm.isProviderEnabled(LocationManager.NETWORK_PROVIDER));
                if (!on) log("Locatie staat uit: op deze Android-versie vindt zoeken dan geen toestellen.");
                if (!on) msg = "Zet Locatie aan (nodig om Bluetooth-toestellen te vinden op deze tablet).";
            } catch (Exception ignored) { }
        }
        if (!adapter.isEnabled()) {
            try {
                a.startActivity(new Intent(BluetoothAdapter.ACTION_REQUEST_ENABLE));
            } catch (Exception e) {
                log("Bluetooth aanzetten mislukt: " + e);
            }
            setState("off", "Zet Bluetooth aan.");
            return false;
        }
        return true;
    }

    // ---------- zoeken ----------
    private final ScanCallback scanCb = new ScanCallback() {
        @Override
        public void onScanResult(int callbackType, ScanResult r) {
            BluetoothDevice d = r.getDevice();
            String name = null;
            ScanRecord rec = r.getScanRecord();
            if (rec != null) name = rec.getDeviceName();
            if (name == null) {
                try { name = d.getName(); } catch (Exception ignored) { }
            }
            boolean bike = false;
            if (rec != null && rec.getServiceUuids() != null) {
                for (ParcelUuid u : rec.getServiceUuids()) {
                    UUID x = u.getUuid();
                    if (x.equals(S_FTMS) || x.equals(S_CP) || x.equals(S_CSC)) bike = true;
                }
            }
            if (name != null) {
                String n = name.toLowerCase();
                if (n.startsWith("haoboo") || n.startsWith("sense") || n.contains("bike") || n.contains("csc")) bike = true;
            }
            try {
                JSONObject o = new JSONObject();
                o.put("a", d.getAddress());
                o.put("n", name == null ? "" : name);
                o.put("r", r.getRssi());
                o.put("bike", bike ? 1 : 0);
                synchronized (CyclecircleBle.this) {
                    JSONObject old = devices.get(d.getAddress());
                    if (old != null && old.optInt("bike") == 1) o.put("bike", 1);
                    if (old != null && o.optString("n").isEmpty()) o.put("n", old.optString("n"));
                    devices.put(d.getAddress(), o);
                }
            } catch (Exception ignored) { }
        }

        @Override
        public void onScanFailed(int errorCode) {
            scanning = false;
            setState("error", "Zoeken mislukt (code " + errorCode + "). Zet Bluetooth uit en aan.");
        }
    };

    @UsedByGodot
    public void startScan() {
        wantScan = true;
        if (!ensureReady()) return;
        doScan();
    }

    private void doScan() {
        if (scanning) return;
        scanner = adapter.getBluetoothLeScanner();
        if (scanner == null) {
            setState("error", "Bluetooth-scanner niet beschikbaar.");
            return;
        }
        synchronized (this) { devices.clear(); }
        addKnownDevices();
        ScanSettings s = new ScanSettings.Builder().setScanMode(ScanSettings.SCAN_MODE_LOW_LATENCY).build();
        try {
            scanner.startScan(null, s, scanCb);
            scanning = true;
            setState("scanning", "Zoeken naar fietsen…");
            main.postDelayed(this::stopScan, 25000);
        } catch (Exception e) {
            setState("error", "Zoeken mislukt: " + e.getMessage());
        }
    }

    /** Toestellen die al verbonden of gekoppeld zijn, adverteren vaak niet meer: die tonen we ook. */
    private void addKnownDevices() {
        Activity a = getActivity();
        if (a == null || adapter == null) return;
        try {
            BluetoothManager bm = (BluetoothManager) a.getSystemService(Context.BLUETOOTH_SERVICE);
            List<BluetoothDevice> list = new ArrayList<>();
            if (bm != null) list.addAll(bm.getConnectedDevices(BluetoothProfile.GATT));
            list.addAll(adapter.getBondedDevices());
            for (BluetoothDevice d : list) {
                String name = "";
                try { name = d.getName() == null ? "" : d.getName(); } catch (Exception ignored) { }
                String n = name.toLowerCase();
                boolean bike = n.startsWith("haoboo") || n.startsWith("sense") || n.contains("bike") || n.contains("csc");
                JSONObject o = new JSONObject();
                o.put("a", d.getAddress());
                o.put("n", name);
                o.put("r", -1);
                o.put("bike", bike ? 1 : 0);
                o.put("known", 1);
                synchronized (this) { if (!devices.containsKey(d.getAddress())) devices.put(d.getAddress(), o); }
            }
            log("Bekende toestellen: " + list.size());
        } catch (Exception e) {
            log("Bekende toestellen lezen mislukt: " + e.getMessage());
        }
    }

    @UsedByGodot
    public void stopScan() {
        wantScan = false;
        if (scanning && scanner != null) {
            try { scanner.stopScan(scanCb); } catch (Exception ignored) { }
        }
        if (scanning && "scanning".equals(st)) setState("idle", "Zoeken gestopt.");
        scanning = false;
    }

    @UsedByGodot
    public String getDevices() {
        JSONArray a = new JSONArray();
        synchronized (this) {
            for (JSONObject o : devices.values()) a.put(o);
        }
        return a.toString();
    }

    // ---------- verbinden ----------
    @UsedByGodot
    public void connectDevice(String address) {
        targetAddress = address;
        retries = 0;
        wantConnected = true;
        if (!ensureReady()) return;
        stopScan();
        doConnect();
    }

    private void doConnect() {
        if (targetAddress == null) return;
        Activity a = getActivity();
        if (a == null) return;
        closeGatt();
        try {
            BluetoothDevice d = adapter.getRemoteDevice(targetAddress);
            try { deviceName = d.getName() != null ? d.getName() : ""; } catch (Exception ignored) { }
            setState("connecting", "Verbinden met " + (deviceName.isEmpty() ? targetAddress : deviceName) + "…");
            main.post(() -> {
                try {
                    gatt = d.connectGatt(a, false, gattCb, BluetoothDevice.TRANSPORT_LE);
                } catch (Exception e) {
                    setState("error", "Verbinden mislukt: " + e.getMessage());
                }
            });
        } catch (Exception e) {
            setState("error", "Verbinden mislukt: " + e.getMessage());
        }
    }

    private void closeGatt() {
        if (gatt != null) {
            try { gatt.disconnect(); } catch (Exception ignored) { }
            try { gatt.close(); } catch (Exception ignored) { }
            gatt = null;
        }
    }

    @UsedByGodot
    public void disconnectDevice() {
        wantConnected = false;
        closeGatt();
        setState("idle", "Losgekoppeld.");
    }

    private final BluetoothGattCallback gattCb = new BluetoothGattCallback() {
        @Override
        public void onConnectionStateChange(BluetoothGatt g, int status, int newState) {
            log("Verbindingsstatus " + newState + " (code " + status + ")");
            if (status != BluetoothGatt.GATT_SUCCESS && newState != BluetoothProfile.STATE_CONNECTED) {
                try { g.close(); } catch (Exception ignored) { }
                if (g == gatt) gatt = null;
                retries++;
                if (wantConnected && retries <= 4) {
                    setState("connecting", "Opnieuw proberen (" + retries + "/4)… fout " + status);
                    main.postDelayed(() -> { if (wantConnected) doConnect(); }, 1200L * retries);
                } else {
                    setState("error", "Verbinden lukt niet (fout " + status + "). Staat de fiets aan en is hij niet verbonden met een andere app of Chrome?");
                }
                return;
            }
            if (newState == BluetoothProfile.STATE_CONNECTED) {
                retries = 0;
                log("GATT verbonden, diensten zoeken");
                main.postDelayed(() -> { try { g.discoverServices(); } catch (Exception e) { log("Diensten zoeken mislukt: " + e); } }, 600);
            } else if (newState == BluetoothProfile.STATE_DISCONNECTED) {
                setState("disconnected", "Verbinding verbroken" + (wantConnected ? ", opnieuw proberen…" : "."));
                if (wantConnected) main.postDelayed(() -> { if (wantConnected) doConnect(); }, 2500);
            }
        }

        @Override
        public void onServicesDiscovered(BluetoothGatt g, int status) {
            StringBuilder sb = new StringBuilder();
            for (BluetoothGattService s : g.getServices()) sb.append(s.getUuid().toString().substring(4, 8)).append(' ');
            log("Diensten: " + sb);
            cccdQueue.clear();
            BluetoothGattCharacteristic ftms = ch(g, S_FTMS, C_BIKE), cp = ch(g, S_CP, C_CPM), csc = ch(g, S_CSC, C_CSCM), hrm = ch(g, S_HR, C_HRM);
            if (ftms != null) { queue(g, ftms); source = "FTMS"; }
            else if (cp != null) { queue(g, cp); source = "Cycling Power"; if (csc != null) queue(g, csc); }
            else if (csc != null) { queue(g, csc); source = "Snelheid/cadans"; }
            if (hrm != null) queue(g, hrm);
            if (cccdQueue.isEmpty()) {
                setState("error", "Verbonden, maar de fiets stuurt geen vermogen of cadans. Diensten: " + sb);
                return;
            }
            next(g);
        }

        @Override
        public void onDescriptorWrite(BluetoothGatt g, BluetoothGattDescriptor d, int status) {
            log("Meldingen aan voor " + d.getCharacteristic().getUuid().toString().substring(4, 8) + " (status " + status + ")");
            next(g);
        }

        @Override
        public void onCharacteristicChanged(BluetoothGatt g, BluetoothGattCharacteristic c, byte[] value) {
            handle(c.getUuid(), value);
        }

        @Override
        @SuppressWarnings("deprecation")
        public void onCharacteristicChanged(BluetoothGatt g, BluetoothGattCharacteristic c) {
            handle(c.getUuid(), c.getValue());
        }
    };

    private BluetoothGattCharacteristic ch(BluetoothGatt g, UUID s, UUID c) {
        BluetoothGattService sv = g.getService(s);
        return sv == null ? null : sv.getCharacteristic(c);
    }

    private void queue(BluetoothGatt g, BluetoothGattCharacteristic c) {
        g.setCharacteristicNotification(c, true);
        BluetoothGattDescriptor d = c.getDescriptor(CCCD);
        if (d != null) cccdQueue.add(d);
    }

    @SuppressWarnings("deprecation")
    private void next(BluetoothGatt g) {
        BluetoothGattDescriptor d = cccdQueue.poll();
        if (d == null) {
            setState("connected", "Verbonden via " + source);
            return;
        }
        if (Build.VERSION.SDK_INT >= 33) {
            g.writeDescriptor(d, BluetoothGattDescriptor.ENABLE_NOTIFICATION_VALUE);
        } else {
            d.setValue(BluetoothGattDescriptor.ENABLE_NOTIFICATION_VALUE);
            g.writeDescriptor(d);
        }
    }

    // ---------- data ----------
    private static int u8(byte[] v, int o) { return v[o] & 0xff; }
    private static int u16(byte[] v, int o) { return (v[o] & 0xff) | ((v[o + 1] & 0xff) << 8); }
    private static int s16(byte[] v, int o) { return (short) u16(v, o); }

    private int dataLogged = 0;

    private void handle(UUID u, byte[] v) {
        if (v == null || v.length < 2) return;
        long now = SystemClock.elapsedRealtime();
        if (dataLogged < 6) {
            dataLogged++;
            StringBuilder sb = new StringBuilder();
            for (byte b : v) sb.append(String.format("%02x ", b));
            log(u.toString().substring(4, 8) + ": " + sb);
        }
        try {
            if (u.equals(C_BIKE)) {
                int o = 0, f = u16(v, o); o += 2;
                if ((f & 1) == 0) o += 2;
                if ((f & 2) != 0) o += 2;
                if ((f & 4) != 0) { cadence = u16(v, o) / 2.0; cAt = now; o += 2; }
                if ((f & 8) != 0) o += 2;
                if ((f & 16) != 0) o += 3;
                if ((f & 32) != 0) o += 2;
                if ((f & 64) != 0) { power = Math.max(0, s16(v, o)); pAt = now; o += 2; }
                if ((f & 128) != 0) o += 2;
                if ((f & 256) != 0) o += 5;
                if ((f & 512) != 0 && o < v.length) { hr = u8(v, o); hrAt = now; }
            } else if (u.equals(C_CPM)) {
                int o = 0, f = u16(v, o); o += 2;
                power = Math.max(0, s16(v, o)); pAt = now; o += 2;
                if ((f & 1) != 0) o += 1;
                if ((f & 4) != 0) o += 2;
                if ((f & 16) != 0) o += 6;
                if ((f & 32) != 0 && o + 4 <= v.length) crank(u16(v, o), u16(v, o + 2), now);
            } else if (u.equals(C_CSCM)) {
                int o = 0, f = u8(v, o); o += 1;
                if ((f & 1) != 0) o += 6;
                if ((f & 2) != 0 && o + 4 <= v.length) crank(u16(v, o), u16(v, o + 2), now);
            } else if (u.equals(C_HRM)) {
                int f = u8(v, 0);
                hr = (f & 1) != 0 ? u16(v, 1) : u8(v, 1);
                hrAt = now;
            }
        } catch (Exception e) {
            log("Data niet leesbaar: " + e);
        }
    }

    private void crank(int rev, int t, long now) {
        if (lastRev >= 0) {
            int dr = (rev - lastRev + 65536) % 65536;
            double dt = ((t - lastT + 65536) % 65536) / 1024.0;
            if (dr > 0 && dt > 0) {
                double c = 60.0 * dr / dt;
                if (c < 250) { cadence = c; cAt = now; }
                lastCrankAt = now;
            } else if (now - lastCrankAt > 2500) {
                cadence = 0; cAt = now;
            }
            if (dr == 0 && dt == 0) return;
        } else {
            lastCrankAt = now;
        }
        lastRev = rev;
        lastT = t;
    }

    @UsedByGodot
    public String getState() {
        // toestemming net gegeven? dan het gevraagde alsnog doen
        if (("permission".equals(st) || "off".equals(st)) && hasPermissions() && adapter != null && adapter.isEnabled()) {
            if (wantConnected) doConnect(); else if (wantScan) doScan();
        } else if ("permission".equals(st) && hasPermissions()) {
            if (ensureReady()) { if (wantConnected) doConnect(); else if (wantScan) doScan(); }
        }
        long now = SystemClock.elapsedRealtime();
        JSONObject o = new JSONObject();
        try {
            synchronized (this) {
                o.put("st", st);
                o.put("msg", msg);
                o.put("name", deviceName);
                o.put("src", source);
                o.put("log", new JSONArray(logLines));
            }
            o.put("p", power);
            o.put("c", cadence);
            o.put("hr", hr);
            o.put("pAge", pAt == 0 ? 99999 : now - pAt);
            o.put("cAge", cAt == 0 ? 99999 : now - cAt);
            o.put("hrAge", hrAt == 0 ? 99999 : now - hrAt);
        } catch (Exception ignored) { }
        return o.toString();
    }
}
