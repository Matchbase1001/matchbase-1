export const CREDENTIAL_KINDS = [
  { id: "degree", label: "University degree", detail: "A higher-education award from a university or college." },
  { id: "vet", label: "Vocational qualification", detail: "A nationally recognised VET qualification, such as a certificate or diploma." },
  { id: "certificate", label: "Certificate or training", detail: "A short course or training credential that is not a full qualification." },
  { id: "licence", label: "Professional licence", detail: "A licence to practise, such as RSA, a trade licence, or a registration." },
  { id: "industry", label: "Industry certification", detail: "A credential issued by an industry body." },
] as const;

export type CredentialKind = (typeof CREDENTIAL_KINDS)[number]["id"];

export function qualificationKey(item: { name: string; issuer?: string }) {
  return `${item.name.trim().toLowerCase()}::${(item.issuer ?? "").trim().toLowerCase()}`;
}

export function qualificationMatches(item: { name: string; issuer?: string }, key: string) {
  let decoded = key;
  try {
    decoded = decodeURIComponent(key);
  } catch {
    decoded = key;
  }
  return qualificationKey(item) === decoded;
}

export interface QualificationMethod {
  id: "usi" | "myequals" | "issuer" | "registry" | "digital" | "document";
  title: string;
  detail: string;
  available: boolean;
}

/** Only a method with a connected checker is available. A document upload is never treated as verified. */
export function qualificationMethods(kind: CredentialKind): QualificationMethod[] {
  const methods: QualificationMethod[] = [];
  if (kind === "vet") {
    methods.push({
      id: "usi",
      title: "USI VET transcript",
      available: false,
      detail: "An Australian USI transcript is a government-authenticated share of nationally recognised VET qualifications the student consents to release. It does not cover every licence, higher-education degree, or unaccredited course. No USI connection is configured.",
    });
  }
  if (kind === "degree") {
    methods.push({
      id: "myequals",
      title: "My eQuals share",
      available: false,
      detail: "My eQuals is an issuer-backed share for participating higher-education providers. No My eQuals connection is configured, so a pasted link cannot be checked.",
    });
  }
  methods.push(
    { id: "issuer", title: "Ask the issuer", available: false, detail: "No qualification issuer is connected, so Matchbase cannot request a result from the organisation that awarded this." },
    { id: "registry", title: "Official registry", available: false, detail: "No licence or professional register is connected." },
    { id: "digital", title: "Digital credential", available: false, detail: "No issuer-backed credential wallet is connected. Pasting a badge link does not verify it." },
    {
      id: "document",
      title: "Upload a supporting document",
      available: true,
      detail: "The file is stored privately. The record stays “evidence uploaded” until an issuer or an authorised review confirms it. Uploading does not verify the credential.",
    },
  );
  return methods;
}
