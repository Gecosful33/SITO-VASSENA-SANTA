// Contenuti editoriali delle due case (testi riscritti a partire dagli annunci, non copiati).
// Le foto vanno caricate in site/public/img/<slug>/ e elencate in `photos`.
import type { Lang } from "../i18n/ui";

type L = Record<Lang, string>;

export interface Property {
  slug: string;
  name: string;
  place: L;
  water: L; // lago / mare
  accent: string; // colore di accento della casa
  guests: number;
  bedrooms: number;
  beds: number;
  bathrooms: number;
  sizeSqm?: number;
  fromPrice: number; // € / notte indicativo per le card (il prezzo reale arriva dall'API)
  rating?: { value: number; count: number };
  intro: L;
  body: Record<Lang, string[]>;
  highlights: Record<Lang, string[]>;
  amenities: Record<Lang, string[]>;
  rules: Record<Lang, string[]>;
  checkin: string;
  checkout: string;
  map: { lat: number; lng: number; label: L };
  nearby: Record<Lang, string[]>;
  photos: { src: string; alt: L }[];
  cin?: string;
}

export const properties: Property[] = [
  {
    slug: "villa-franca",
    name: "Villa Franca",
    place: { it: "Vassena · Oliveto Lario, Lago di Como", en: "Vassena · Oliveto Lario, Lake Como" },
    water: { it: "Lago", en: "Lake" },
    accent: "#2f5d50",
    guests: 6,
    bedrooms: 3,
    beds: 4,
    bathrooms: 2,
    fromPrice: 350,
    rating: { value: 4.95, count: 19 },
    intro: {
      it: "Una villa con giardino che scende fino all'acqua, sulla sponda lecchese del Lario.",
      en: "A villa whose garden runs right down to the water, on the Lecco shore of Lake Como.",
    },
    body: {
      it: [
        "Villa Franca si trova a Vassena, piccolo borgo di Oliveto Lario affacciato sul ramo di Lecco del Lago di Como, ai piedi del Triangolo Lariano. Il giardino privato termina con una piccola spiaggia riservata: si nuota, si esce in kayak e si cena all'aperto guardando il lago.",
        "All'interno: due camere matrimoniali e una terza con due letti singoli, un ampio soggiorno con zona pranzo e cucina completamente attrezzata con vista lago, due bagni (uno con doccia, uno con vasca).",
        "Bellagio, Varenna e Lecco sono facilmente raggiungibili in auto o in battello.",
      ],
      en: [
        "Villa Franca sits in Vassena, a small hamlet of Oliveto Lario on the Lecco branch of Lake Como, at the foot of the Triangolo Lariano mountains. The private garden ends in a small reserved beach: swim, paddle out by kayak and dine outdoors facing the lake.",
        "Inside: two double bedrooms and a third with two single beds, a generous living room with dining area and a fully equipped kitchen with lake views, two bathrooms (one with shower, one with bathtub).",
        "Bellagio, Varenna and Lecco are an easy drive or ferry ride away.",
      ],
    },
    highlights: {
      it: ["Accesso privato al lago", "Giardino con barbecue", "Kayak a disposizione", "Parcheggio gratuito"],
      en: ["Private lake access", "Garden with barbecue", "Kayak included", "Free on-site parking"],
    },
    amenities: {
      it: ["Wi-Fi", "Cucina attrezzata", "Spazio di lavoro", "Smart TV 55\" con Netflix e Prime Video", "Lavatrice", "Parcheggio gratuito in loco", "Barbecue a carbonella", "Kayak", "Zona pranzo esterna", "Self check-in"],
      en: ["Wi-Fi", "Equipped kitchen", "Dedicated workspace", "55\" smart TV with Netflix and Prime Video", "Washing machine", "Free on-site parking", "Charcoal barbecue", "Kayak", "Outdoor dining area", "Self check-in"],
    },
    rules: {
      it: ["Self check-in con cassetta di sicurezza", "Telecamere esterne presenti nella proprietà", "Lago con accesso diretto: sorvegliare i bambini", "Non fumatori all'interno"],
      en: ["Self check-in with key lockbox", "Exterior security cameras on the property", "Direct lake access: supervise children", "No smoking indoors"],
    },
    checkin: "15:00–22:00",
    checkout: "10:00",
    map: { lat: 45.9271, lng: 9.2856, label: { it: "Vassena, Oliveto Lario (LC)", en: "Vassena, Oliveto Lario (LC)" } },
    nearby: {
      it: ["Bellagio – 15 min in auto", "Lecco – 25 min", "Imbarcadero battelli – a piedi", "Milano – 1 h 15"],
      en: ["Bellagio – 15 min drive", "Lecco – 25 min", "Ferry pier – walking distance", "Milan – 1 h 15"],
    },
    photos: [],
  },
  {
    slug: "tigullio",
    name: "Casa Tigullio",
    place: { it: "Santa Margherita Ligure, Golfo del Tigullio", en: "Santa Margherita Ligure, Gulf of Tigullio" },
    water: { it: "Mare", en: "Sea" },
    accent: "#1f4e79",
    guests: 4,
    bedrooms: 2,
    beds: 2,
    bathrooms: 2,
    sizeSqm: 90,
    fromPrice: 220,
    intro: {
      it: "Un appartamento luminoso con terrazzo, a sei minuti a piedi dalle spiagge di Santa Margherita.",
      en: "A bright apartment with a terrace, a six-minute walk from Santa Margherita's beaches.",
    },
    body: {
      it: [
        "Casa Tigullio è un appartamento di circa 90 m² in una via tranquilla di Santa Margherita Ligure, a pochi passi da Bagni Rosa e dalla passeggiata a mare, a 700 metri da Villa Durazzo.",
        "Due camere da letto, due bagni, cucina completa con lavastoviglie, aria condizionata e un terrazzo soleggiato per colazioni e aperitivi. L'edificio ha l'ascensore.",
        "Portofino, San Fruttuoso e l'Area Marina Protetta sono a pochi minuti in battello o in autobus; la stazione è a 1,5 km.",
      ],
      en: [
        "Casa Tigullio is an approx. 90 m² apartment on a quiet street in Santa Margherita Ligure, steps from Bagni Rosa and the seafront promenade, 700 metres from Villa Durazzo.",
        "Two bedrooms, two bathrooms, a full kitchen with dishwasher, air conditioning and a sunny terrace for breakfast and aperitivo. The building has a lift.",
        "Portofino, San Fruttuoso and the Marine Protected Area are minutes away by boat or bus; the train station is 1.5 km away.",
      ],
    },
    highlights: {
      it: ["Terrazzo soleggiato", "Aria condizionata", "6 min a piedi dal mare", "Due bagni"],
      en: ["Sunny terrace", "Air conditioning", "6-min walk to the sea", "Two bathrooms"],
    },
    amenities: {
      it: ["Wi-Fi", "Aria condizionata", "Cucina con forno e lavastoviglie", "Lavatrice", "Scrivania", "TV a schermo piatto", "Vasca da bagno", "Ascensore", "Biancheria e asciugamani", "Ingresso privato"],
      en: ["Wi-Fi", "Air conditioning", "Kitchen with oven and dishwasher", "Washing machine", "Desk", "Flat-screen TV", "Bathtub", "Lift", "Linen and towels", "Private entrance"],
    },
    rules: {
      it: ["Nessun parcheggio privato: parcheggi pubblici nelle vicinanze", "Non fumatori", "Imposta di soggiorno comunale inclusa nel totale"],
      en: ["No private parking: public car parks nearby", "Non-smoking", "Municipal tourist tax included in the total"],
    },
    checkin: "15:00–20:00",
    checkout: "10:00",
    map: { lat: 44.3326, lng: 9.2163, label: { it: "Via Tigullio, Santa Margherita Ligure (GE)", en: "Via Tigullio, Santa Margherita Ligure (GE)" } },
    nearby: {
      it: ["Spiaggia Bagni Rosa – 500 m", "Villa Durazzo – 700 m", "Portofino – 5 km", "Aeroporto di Genova – 42 km"],
      en: ["Bagni Rosa beach – 500 m", "Villa Durazzo – 700 m", "Portofino – 5 km", "Genoa airport – 42 km"],
    },
    photos: [],
  },
];

export const bySlug = (slug: string) => properties.find((p) => p.slug === slug)!;
