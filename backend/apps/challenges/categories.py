"""Canonical challenge category taxonomy for the KIUT Cyber Competition."""

CATEGORY_DEFINITIONS = [
    {
        "name": "Web Exploitation",
        "description": "Web application flaws, source review, authentication logic and injection.",
    },
    {
        "name": "Cryptography",
        "description": "Encoding, classical ciphers, key recovery and cryptographic weaknesses.",
    },
    {
        "name": "Digital Forensics",
        "description": "Logs, disk artefacts, metadata, email headers and file carving.",
    },
    {
        "name": "OSINT",
        "description": "Open-source investigation, pivoting and infrastructure correlation.",
    },
    {
        "name": "Reverse Engineering",
        "description": "Understanding programs, bytecode, virtual machines and custom formats.",
    },
    {
        "name": "Binary Exploitation (Pwn)",
        "description": "Memory corruption, stack and heap flaws, and exploit reasoning.",
    },
    {
        "name": "Steganography",
        "description": "Hidden data in images, audio, metadata and file structures.",
    },
    {
        "name": "Miscellaneous",
        "description": "General problem solving, scripting, data reconciliation and formats.",
    },
    {
        "name": "Mobile Security",
        "description": "Android and mobile application configuration, storage and code analysis.",
    },
    {
        "name": "Hardware and IoT",
        "description": "Firmware, embedded devices, protocols and hardware interfaces.",
    },
    {
        "name": "Network Security",
        "description": "Packet captures, DNS, protocols and network traffic analysis.",
    },
    {
        "name": "Cloud Security",
        "description": "Cloud identities, storage policies, audit trails and misconfiguration.",
    },
    {
        "name": "Malware Analysis",
        "description": "Static analysis of suspicious scripts, droppers and command-and-control.",
    },
    {
        "name": "Incident Response / DFIR",
        "description": "Detection, timeline correlation and response to security incidents.",
    },
    {
        "name": "Blockchain Security",
        "description": "Smart contracts, transactions and on-chain data analysis.",
    },
]

CATEGORY_NAMES = [item["name"] for item in CATEGORY_DEFINITIONS]
CATEGORY_DESCRIPTIONS = {item["name"]: item["description"] for item in CATEGORY_DEFINITIONS}
