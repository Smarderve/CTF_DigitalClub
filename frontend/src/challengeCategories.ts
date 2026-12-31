export interface OfficialChallengeCategory {
  slug: string;
  name: string;
  description: string;
  order: number;
}

export const OFFICIAL_CHALLENGE_CATEGORIES: OfficialChallengeCategory[] = [
  { slug: "crypto", name: "Crypto", description: "Cryptography, encodings, ciphers, hashes and cryptographic analysis.", order: 0 },
  { slug: "web", name: "Web", description: "Web application security, HTTP, authentication, input validation and API security.", order: 1 },
  { slug: "pwn", name: "Pwn", description: "Binary exploitation, memory corruption, buffer overflows and program behaviour.", order: 2 },
  { slug: "forensic", name: "Forensic", description: "Digital forensics, file and metadata analysis, disk, memory and network evidence.", order: 3 },
  { slug: "osint", name: "OSINT", description: "Open-source intelligence, public information discovery and correlation.", order: 4 },
  { slug: "reversing", name: "Reversing", description: "Reverse engineering, executable and binary analysis, decompilation and disassembly.", order: 5 },
  { slug: "quantum", name: "Quantum", description: "Quantum computing, algorithms, circuits, cryptography and information concepts.", order: 6 },
  { slug: "blockchain", name: "Blockchain", description: "Smart contract analysis, blockchain transactions, Web3 security and protocol concepts.", order: 7 },
];

export const OFFICIAL_CATEGORY_NAMES = OFFICIAL_CHALLENGE_CATEGORIES.map((item) => item.name);
