export type Role = "Duelist" | "Initiator" | "Controller" | "Sentinel";
export type AgentGender = "Male" | "Female" | "Non-binary";
export type AgentRegion =
  | "Africa"
  | "Asia"
  | "Europe"
  | "North America"
  | "South America"
  | "Oceania"
  | "Unknown";
export type AgentPowerSource = "Radiant" | "Tech" | "Artifact" | "Radivore";

export type Agent = {
  id: string;
  name: string;
  role: Role;
  gender: AgentGender;
  origin: string;
  region: AgentRegion;
  releaseYear: number;
  powerSource: AgentPowerSource;
};

export const AGENTS: Agent[] = [
  { id: "astra", name: "astra", role: "Controller", gender: "Female", origin: "Ghana", region: "Africa", releaseYear: 2021, powerSource: "Radiant" },
  { id: "breach", name: "breach", role: "Initiator", gender: "Male", origin: "Sweden", region: "Europe", releaseYear: 2020, powerSource: "Tech" },
  { id: "brimstone", name: "brimstone", role: "Controller", gender: "Male", origin: "United States", region: "North America", releaseYear: 2020, powerSource: "Tech" },
  { id: "chamber", name: "chamber", role: "Sentinel", gender: "Male", origin: "France", region: "Europe", releaseYear: 2021, powerSource: "Tech" },
  { id: "clove", name: "clove", role: "Controller", gender: "Non-binary", origin: "Scotland", region: "Europe", releaseYear: 2024, powerSource: "Radiant" },
  { id: "cypher", name: "cypher", role: "Sentinel", gender: "Male", origin: "Morocco", region: "Africa", releaseYear: 2020, powerSource: "Tech" },
  { id: "deadlock", name: "deadlock", role: "Sentinel", gender: "Female", origin: "Norway", region: "Europe", releaseYear: 2023, powerSource: "Tech" },
  { id: "fade", name: "fade", role: "Initiator", gender: "Female", origin: "Turkey", region: "Europe", releaseYear: 2022, powerSource: "Radiant" },
  { id: "gekko", name: "gekko", role: "Initiator", gender: "Male", origin: "United States", region: "North America", releaseYear: 2023, powerSource: "Radivore" },
  { id: "harbor", name: "harbor", role: "Controller", gender: "Male", origin: "India", region: "Asia", releaseYear: 2022, powerSource: "Artifact" },
  { id: "hush", name: "hush", role: "Duelist", gender: "Female", origin: "China", region: "Asia", releaseYear: 2026, powerSource: "Radiant" },
  { id: "iso", name: "iso", role: "Duelist", gender: "Male", origin: "China", region: "Asia", releaseYear: 2023, powerSource: "Radiant" },
  { id: "jett", name: "jett", role: "Duelist", gender: "Female", origin: "South Korea", region: "Asia", releaseYear: 2020, powerSource: "Radiant" },
  { id: "kayo", name: "kayo", role: "Initiator", gender: "Male", origin: "Unknown", region: "Unknown", releaseYear: 2021, powerSource: "Tech" },
  { id: "killjoy", name: "killjoy", role: "Sentinel", gender: "Female", origin: "Germany", region: "Europe", releaseYear: 2020, powerSource: "Tech" },
  { id: "miks", name: "miks", role: "Controller", gender: "Male", origin: "Croatia", region: "Europe", releaseYear: 2026, powerSource: "Radiant" },
  { id: "neon", name: "neon", role: "Duelist", gender: "Female", origin: "Philippines", region: "Asia", releaseYear: 2022, powerSource: "Radiant" },
  { id: "omen", name: "omen", role: "Controller", gender: "Male", origin: "Unknown", region: "Unknown", releaseYear: 2020, powerSource: "Radiant" },
  { id: "phoenix", name: "phoenix", role: "Duelist", gender: "Male", origin: "United Kingdom", region: "Europe", releaseYear: 2020, powerSource: "Radiant" },
  { id: "raze", name: "raze", role: "Duelist", gender: "Female", origin: "Brazil", region: "South America", releaseYear: 2020, powerSource: "Tech" },
  { id: "reyna", name: "reyna", role: "Duelist", gender: "Female", origin: "Mexico", region: "North America", releaseYear: 2020, powerSource: "Radiant" },
  { id: "sage", name: "sage", role: "Sentinel", gender: "Female", origin: "China", region: "Asia", releaseYear: 2020, powerSource: "Radiant" },
  { id: "skye", name: "skye", role: "Initiator", gender: "Female", origin: "Australia", region: "Oceania", releaseYear: 2020, powerSource: "Radiant" },
  { id: "sova", name: "sova", role: "Initiator", gender: "Male", origin: "Russia", region: "Europe", releaseYear: 2020, powerSource: "Tech" },
  { id: "tejo", name: "tejo", role: "Initiator", gender: "Male", origin: "Colombia", region: "South America", releaseYear: 2025, powerSource: "Tech" },
  { id: "veto", name: "veto", role: "Sentinel", gender: "Male", origin: "Senegal", region: "Africa", releaseYear: 2025, powerSource: "Radiant" },
  { id: "viper", name: "viper", role: "Controller", gender: "Female", origin: "United States", region: "North America", releaseYear: 2020, powerSource: "Tech" },
  { id: "vyse", name: "vyse", role: "Sentinel", gender: "Female", origin: "Unknown", region: "Unknown", releaseYear: 2024, powerSource: "Tech" },
  { id: "waylay", name: "waylay", role: "Duelist", gender: "Female", origin: "Thailand", region: "Asia", releaseYear: 2025, powerSource: "Radiant" },
  { id: "yoru", name: "yoru", role: "Duelist", gender: "Male", origin: "Japan", region: "Asia", releaseYear: 2021, powerSource: "Radiant" },
];
