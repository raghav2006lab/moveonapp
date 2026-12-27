export interface Place { name: string; lat: number; lng: number }

export interface PlaceProvider {
  search(text: string): Promise<Place[]>;
}

/**
 * API SLOT: place search (maps).
 * Until a maps service is connected, searches work at city level, using the approximate centre of each city below.
 * To connect one, write a PlaceProvider that calls it (keep the key out of the app code) and use it as `placeProvider`.
 */
export const CITIES: Place[] = [
  { name: 'Delhi', lat: 28.6139, lng: 77.209 },
  { name: 'Gurugram', lat: 28.4595, lng: 77.0266 },
  { name: 'Noida', lat: 28.5355, lng: 77.391 },
  { name: 'Faridabad', lat: 28.4089, lng: 77.3178 },
  { name: 'Sonipat', lat: 28.9931, lng: 77.0151 },
  { name: 'Rohtak', lat: 28.8955, lng: 76.6066 },
  { name: 'Bhiwani', lat: 28.793, lng: 76.1394 },
  { name: 'Jind', lat: 29.3162, lng: 76.316 },
  { name: 'Hisar', lat: 29.1492, lng: 75.7217 },
  { name: 'Sirsa', lat: 29.5349, lng: 75.0288 },
  { name: 'Panipat', lat: 29.3909, lng: 76.9635 },
  { name: 'Karnal', lat: 29.6857, lng: 76.9905 },
  { name: 'Kurukshetra', lat: 29.9695, lng: 76.8783 },
  { name: 'Ambala', lat: 30.3782, lng: 76.7767 },
  { name: 'Chandigarh', lat: 30.7333, lng: 76.7794 },
  { name: 'Ludhiana', lat: 30.901, lng: 75.8573 },
  { name: 'Amritsar', lat: 31.634, lng: 74.8723 },
  { name: 'Dehradun', lat: 30.3165, lng: 78.0322 },
  { name: 'Jaipur', lat: 26.9124, lng: 75.7873 },
  { name: 'Agra', lat: 27.1767, lng: 78.0081 },
  { name: 'Lucknow', lat: 26.8467, lng: 80.9462 },
  { name: 'Ahmedabad', lat: 23.0225, lng: 72.5714 },
  { name: 'Mumbai', lat: 19.076, lng: 72.8777 },
  { name: 'Pune', lat: 18.5204, lng: 73.8567 },
  { name: 'Hyderabad', lat: 17.385, lng: 78.4867 },
  { name: 'Bengaluru', lat: 12.9716, lng: 77.5946 },
  { name: 'Chennai', lat: 13.0827, lng: 80.2707 },
  { name: 'Kolkata', lat: 22.5726, lng: 88.3639 },
];

export const cityPlaceProvider: PlaceProvider = {
  async search(text) {
    const q = text.trim().toLowerCase();
    if (!q) return [];
    const starts = CITIES.filter((c) => c.name.toLowerCase().startsWith(q));
    const inside = CITIES.filter((c) => !c.name.toLowerCase().startsWith(q) && c.name.toLowerCase().includes(q));
    // OpenStreetMap contributors, way 129800534
    const garden={name:'University Rose Garden, Panjab University, Chandigarh',lat:30.75961,lng:76.77074};
    const matches=q.length>=3 && q.split(/\s+/).every(word=>('pu '+garden.name.toLowerCase()).includes(word));
    return [...starts,...(matches?[garden]:[]),...inside];
  },
};

export const placeProvider: PlaceProvider = cityPlaceProvider;
