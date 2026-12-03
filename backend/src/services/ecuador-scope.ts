// Conservative editorial scope, NOT a registry of incidence or absence of disease.
// Catalog content alone and model-generated URLs never constitute geographic evidence.
// New names require editorial inclusion; uncertainty must not become "does not exist".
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
export const unsupportedScopeMessage = "No encontramos información verificada sobre esta enfermedad en Ecuador dentro del alcance revisado de MedInfo Ecuador. Esto no demuestra que no exista en el país. Puedes consultar al MSP o a un profesional de salud para verificarla. ALBA ofrece orientación educativa y no reemplaza una consulta médica.";

// Deterministic response for the explicitly requested example; not an epidemiological claim.
export function mentionsUnsupportedExample(message: string): boolean {
  return /\b(?:ebola|ebolavirus)\b/i.test(message.normalize("NFD").replace(/[\u0300-\u036f]/g, ""));
}
