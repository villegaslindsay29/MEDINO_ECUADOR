// Editorial gate ONLY for creating catalog proposals; never blocks health conversations.
// NOT a registry of incidence or absence. New entries require editorial review.
export const ecuadorDiseaseNames = [
  "Dengue", "Chikungunya", "Zika", "Malaria", "Paludismo", "Fiebre amarilla",
  "Leishmaniasis", "Enfermedad de Chagas", "Chagas", "Leptospirosis",
  "Influenza", "Gripe", "COVID-19", "Tuberculosis", "Neumonía",
  "Asma", "Asma bronquial", "Asma bronquial infantil", "Rinitis alérgica",
  "Hipertensión", "Hipertensión arterial", "Diabetes", "Diabetes tipo 2", "Diabetes mellitus tipo 2",
  "Gastroenteritis", "Gastritis", "Depresión", "Ansiedad", "Trastorno de ansiedad",
  "Anemia", "Anemia ferropénica", "Desnutrición", "Obesidad", "Preeclampsia",
  "Alopecia areata", "Urticaria", "Dermatitis", "Dermatitis atópica", "Acné", "Psoriasis",
  "Rabia", "VIH", "SIDA", "VIH/SIDA", "Infección por VIH", "Cáncer", "Cáncer de mama", "Cáncer de cuello uterino",
] as const;

const normalize = (value: string) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");
const allowed = new Set(ecuadorDiseaseNames.map(normalize));
export function isEcuadorDisease(name: string): boolean { return allowed.has(normalize(name)); }
