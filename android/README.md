# Cyclecircle voor Android (Godot 4.8)

Native Android-app met dezelfde echte Stelvio-data als de webapp, maar gerenderd met Godot (Vulkan):
terrein uit LiDAR met luchtfoto's, 30.000 bomen op hun echte plek, zon met schaduwen, lucht en nevel.
Bluetooth naar de fiets via een eigen Java-plugin (`plugin/`): FTMS, Cycling Power, Speed & Cadence en hartslag.

## Installeren op de tablet
Download `cyclecircle.apk` bij de release **android-latest** op GitHub en open het bestand.
Android vraagt één keer om installeren uit deze bron toe te staan.

## Bouwen
De GitHub-workflow `.github/workflows/android.yml` bouwt bij elke push de plugin (AAR), exporteert de APK
met Godot en zet hem in de release `android-latest`.

## Data
`python3 tools/android_prep.py stelvio.json android/data/stelvio` maakt terrein, weg, bomen, gebouwen en
luchtfoto's; `python3 tools/android_tex.py android/tex` maakt de texturen (sparren, asfalt, ruis).

Testen op pc: `godot --path android -- --shot=3000,15000 --q=1` maakt schermafdrukken in /tmp/shots.
