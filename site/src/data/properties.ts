// Contenuti editoriali delle due case (testi riscritti a partire dagli annunci, non copiati).
// Foto in site/public/img/<slug>/, nell’ordine in cui compaiono.
import type { Lang } from "../i18n/ui";

type L = Record<Lang, string>;

export interface Photo {
  src: string;
  alt: L;
  caption?: L;
}

export interface Property {
  slug: string;
  name: string;
  place: L;
  short: L; // "Lago di Como" / "Riviera ligure"
  guests: number;
  bedrooms: number;
  beds: number;
  bathrooms: number;
  sizeSqm?: number;
  rating?: { value: number; count: number; source: string };
  intro: L;
  body: Record<Lang, string[]>;
  highlights: Record<Lang, string[]>;
  amenities: Record<Lang, string[]>;
  rules: Record<Lang, string[]>;
  checkin: string;
  checkout: string;
  address: L;
  parking: L;
  toWater: L;
  map: { lat: number; lng: number };
  nearby: Record<Lang, [string, string][]>;
  photos: Photo[];
  cin?: string;
  logo?: { src: string; width: number; height: number };
}

const v = (n: string) => `/img/villa-franca/${n}.jpg`;
const t = (n: string) => `/img/tigullio/${n}.jpg`;

export const properties: Property[] = [
  {
    slug: "villa-franca",
    name: "Villa Franca",
    place: { it: "Vassena, Oliveto Lario (LC)", en: "Vassena, Oliveto Lario (LC)" },
    short: { it: "Lago di Como", en: "Lake Como" },
    guests: 6,
    bedrooms: 3,
    beds: 4,
    bathrooms: 2,
    rating: { value: 4.95, count: 19, source: "Airbnb" },
    intro: {
      it: "Una villa con il prato che scende fino all’acqua, sulla sponda lecchese del Lario.",
      en: "A villa whose lawn runs down to the water, on the Lecco shore of Lake Como.",
    },
    body: {
      it: [
        "Villa Franca è a Vassena, piccolo borgo di Oliveto Lario sul ramo di Lecco del Lago di Como, ai piedi del Triangolo Lariano. Il giardino privato finisce su una piccola spiaggia riservata: si nuota, si esce in kayak e si cena all’aperto guardando il lago.",
        "All’interno due camere matrimoniali e una terza con due letti singoli, un ampio soggiorno con zona pranzo e cucina attrezzata con vista lago, due bagni (uno con doccia, uno con vasca).",
        "Bellagio, Varenna e Lecco si raggiungono facilmente in auto o in battello.",
      ],
      en: [
        "Villa Franca sits in Vassena, a small hamlet of Oliveto Lario on the Lecco branch of Lake Como, at the foot of the Triangolo Lariano mountains. The private garden ends on a small reserved beach: swim, paddle out by kayak and dine outdoors facing the lake.",
        "Inside, two double bedrooms and a third with two single beds, a generous living room with dining area and an equipped kitchen with lake views, two bathrooms (one with shower, one with bathtub).",
        "Bellagio, Varenna and Lecco are an easy drive or ferry ride away.",
      ],
    },
    highlights: {
      it: ["Spiaggia privata sul lago", "Giardino con barbecue", "Kayak e SUP", "Parcheggio in loco"],
      en: ["Private lake beach", "Garden with barbecue", "Kayak and paddleboard", "Parking on site"],
    },
    amenities: {
      it: ["Wi-Fi", "Cucina attrezzata", "Spazio di lavoro", "Smart TV 55\" con Netflix e Prime Video", "Lavatrice", "Parcheggio gratuito in loco", "Barbecue a carbonella", "Kayak", "Zona pranzo esterna", "Self check-in"],
      en: ["Wi-Fi", "Equipped kitchen", "Dedicated workspace", "55\" smart TV with Netflix and Prime Video", "Washing machine", "Free on-site parking", "Charcoal barbecue", "Kayak", "Outdoor dining area", "Self check-in"],
    },
    rules: {
      it: ["Self check-in con cassetta di sicurezza", "Telecamere esterne presenti nella proprietà", "Accesso diretto al lago: sorvegliare i bambini", "Non si fuma all’interno"],
      en: ["Self check-in with key lockbox", "Exterior security cameras on the property", "Direct lake access: supervise children", "No smoking indoors"],
    },
    checkin: "15:00 / 22:00",
    checkout: "10:00",
    address: { it: "Vassena, 23865 Oliveto Lario (LC)", en: "Vassena, 23865 Oliveto Lario (LC)" },
    parking: { it: "Gratuito, nella proprietà", en: "Free, on the property" },
    toWater: { it: "In fondo al giardino", en: "At the end of the garden" },
    map: { lat: 45.9271, lng: 9.2856 },
    nearby: {
      it: [["Bellagio", "15 min in auto"], ["Lecco", "25 min in auto"], ["Imbarcadero", "a piedi"], ["Milano", "1 h 15 in auto"]],
      en: [["Bellagio", "15 min by car"], ["Lecco", "25 min by car"], ["Ferry pier", "on foot"], ["Milan", "1 h 15 by car"]],
    },
    photos: [
      { src: v("02"), alt: { it: "Il prato della villa con le sdraio, il lago e le montagne", en: "The villa lawn with loungers, the lake and the mountains" }, caption: { it: "Il prato sul lago", en: "The lawn on the lake" } },
      { src: v("07"), alt: { it: "La spiaggia privata con due kayak e una tavola SUP", en: "The private beach with two kayaks and a paddleboard" }, caption: { it: "La spiaggia privata, con kayak e SUP", en: "The private beach, with kayaks and paddleboard" } },
      { src: v("01"), alt: { it: "Il tavolo da pranzo davanti alle vetrate sul lago", en: "The dining table in front of the lake windows" }, caption: { it: "Sala da pranzo", en: "Dining room" } },
      { src: v("05"), alt: { it: "Il soggiorno con divani bianchi e porte finestre", en: "The living room with white sofas and French windows" }, caption: { it: "Soggiorno", en: "Living room" } },
      { src: v("06"), alt: { it: "Il giardino con gli alberi e il lago sullo sfondo", en: "The garden with trees and the lake beyond" }, caption: { it: "Giardino", en: "Garden" } },
      { src: v("03"), alt: { it: "La villa vista dal giardino, con il cipresso", en: "The villa seen from the garden, with the cypress" }, caption: { it: "La villa dal prato", en: "The villa from the lawn" } },
      { src: v("04"), alt: { it: "La cucina bianca attrezzata", en: "The white equipped kitchen" }, caption: { it: "Cucina", en: "Kitchen" } },
      { src: v("08"), alt: { it: "Il bagno con lavatrice", en: "The bathroom with washing machine" }, caption: { it: "Bagno", en: "Bathroom" } },
    ],
    cin: "IT097060C2ZITYRFO7",
    logo: { src: "/img/villa-franca/logo", width: 900, height: 433 },
  },
  {
    slug: "tigullio",
    name: "Fiori del Tigullio",
    place: { it: "Via Tigullio, Santa Margherita Ligure (GE)", en: "Via Tigullio, Santa Margherita Ligure (GE)" },
    short: { it: "Riviera ligure", en: "Italian Riviera" },
    guests: 6,
    bedrooms: 3,
    beds: 4,
    bathrooms: 2,
    sizeSqm: 90,
    intro: {
      it: "Un appartamento luminoso con terrazzo, a sei minuti a piedi dalle spiagge di Santa Margherita.",
      en: "A bright apartment with a terrace, a six-minute walk from Santa Margherita’s beaches.",
    },
    body: {
      it: [
        "Fiori del Tigullio è un appartamento di circa 90 m² in una via tranquilla di Santa Margherita Ligure, a pochi passi da Bagni Rosa e dalla passeggiata a mare, a 700 metri da Villa Durazzo.",
        "Tre camere da letto (due matrimoniali e una con due letti singoli), due bagni, cucina completa con lavastoviglie, aria condizionata e un terrazzo soleggiato per colazioni e aperitivi. Il palazzo ha l’ascensore.",
        "Portofino, San Fruttuoso e l’Area Marina Protetta sono a pochi minuti in battello o in autobus; la stazione è a 1,5 km.",
      ],
      en: [
        "Fiori del Tigullio is an apartment of about 90 m² on a quiet street in Santa Margherita Ligure, steps from Bagni Rosa and the seafront promenade, 700 metres from Villa Durazzo.",
        "Three bedrooms (two doubles and one with two single beds), two bathrooms, a full kitchen with dishwasher, air conditioning and a sunny terrace for breakfast and aperitivo. The building has a lift.",
        "Portofino, San Fruttuoso and the Marine Protected Area are minutes away by boat or bus; the train station is 1.5 km away.",
      ],
    },
    highlights: {
      it: ["Terrazzo soleggiato", "Aria condizionata", "Spiaggia a 6 minuti a piedi", "Ascensore"],
      en: ["Sunny terrace", "Air conditioning", "Beach a 6-minute walk", "Lift"],
    },
    amenities: {
      it: ["Wi-Fi", "Aria condizionata", "Cucina con forno e lavastoviglie", "Lavatrice", "Scrivania", "TV a schermo piatto", "Vasca da bagno", "Ascensore", "Biancheria e asciugamani", "Ingresso privato"],
      en: ["Wi-Fi", "Air conditioning", "Kitchen with oven and dishwasher", "Washing machine", "Desk", "Flat-screen TV", "Bathtub", "Lift", "Linen and towels", "Private entrance"],
    },
    rules: {
      it: ["Nessun parcheggio privato: parcheggi pubblici nelle vicinanze", "Non fumatori", "Imposta di soggiorno comunale inclusa nel totale"],
      en: ["No private parking: public car parks nearby", "Non-smoking", "Municipal tourist tax included in the total"],
    },
    checkin: "15:00 / 20:00",
    checkout: "10:00",
    address: { it: "Via Tigullio 9, 16038 Santa Margherita Ligure (GE)", en: "Via Tigullio 9, 16038 Santa Margherita Ligure (GE)" },
    parking: { it: "Parcheggi pubblici vicini", en: "Public car parks nearby" },
    toWater: { it: "Bagni Rosa, 500 m", en: "Bagni Rosa, 500 m" },
    map: { lat: 44.3326, lng: 9.2163 },
    nearby: {
      it: [["Spiaggia Bagni Rosa", "500 m"], ["Villa Durazzo", "700 m"], ["Portofino", "5 km"], ["Aeroporto di Genova", "42 km"]],
      en: [["Bagni Rosa beach", "500 m"], ["Villa Durazzo", "700 m"], ["Portofino", "5 km"], ["Genoa airport", "42 km"]],
    },
    photos: [
      { src: t("03"), alt: { it: "Il terrazzo apparecchiato con calici e cappello di paglia", en: "The laid terrace table with glasses and a straw hat" }, caption: { it: "Il terrazzo", en: "The terrace" } },
      { src: t("05"), alt: { it: "Il balcone con vista sulle colline e sui tetti", en: "The balcony looking over the hills and rooftops" }, caption: { it: "Vista dal balcone", en: "From the balcony" } },
      { src: t("04"), alt: { it: "Il soggiorno con poltrone e pavimento in marmo verde", en: "The living room with armchairs and green marble floor" }, caption: { it: "Soggiorno", en: "Living room" } },
      { src: t("01"), alt: { it: "La camera matrimoniale con il vassoio della colazione", en: "The double bedroom with a breakfast tray" }, caption: { it: "Camera matrimoniale", en: "Double bedroom" } },
      { src: t("06"), alt: { it: "Il terrazzo coperto accanto alla seconda camera", en: "The covered terrace beside the second bedroom" }, caption: { it: "Seconda camera e terrazzo", en: "Second bedroom and terrace" } },
      { src: t("02"), alt: { it: "Il corridoio con mobili antichi", en: "The hallway with antique furniture" }, caption: { it: "Ingresso", en: "Hallway" } },
      { src: t("07"), alt: { it: "Uno dei due bagni", en: "One of the two bathrooms" }, caption: { it: "Bagno", en: "Bathroom" } },
    ],
    cin: "IT010054C2L9NEVZW5",
  },
];

export const bySlug = (slug: string) => properties.find((p) => p.slug === slug)!;
