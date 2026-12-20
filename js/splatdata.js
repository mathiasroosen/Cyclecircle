// Fotoscans (Gaussian splats) per wereld. De scans staan al in de assen van de app (x oost, y hoogte, z zuid);
// het middelpunt staat in <url>.json (SPZ bewaart posities maar tot ±2 km).
export const SPLATS = {
  stelvio: {
    startIdx: 6168, startOff: 85, lane: 1.6, // start waar de dashcam reed; scan dekt ongeveer 70-330 m na idx 6150
    list: [{ url: 'assets/splats/stelvio-bocht3.spz' }],
    credit: 'Mapillary-foto\'s van doriel (CC BY-SA 4.0)',
  },
};
