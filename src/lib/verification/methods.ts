import type { VerificationDocType, VerificationMethod } from "@/lib/domain/types";

export const VERIFICATION_METHODS: {
  id: VerificationMethod;
  title: string;
  description: string;
  comingSoon?: boolean;
}[] = [
  {
    id: "domain_email",
    title: "Company work email",
    description: "Receive a one-time code at an email on your company domain (for example you@yourbusiness.com.au).",
  },
  {
    id: "business_documents",
    title: "Business documents",
    description: "Upload ASIC, bank, insurance or similar proof that matches your ABN and legal name.",
  },
  {
    id: "director_identity",
    title: "Director or authorised officer",
    description: "Confirm you may represent the business with a government ID and a signed declaration.",
  },
  {
    id: "address_proof",
    title: "Registered address proof",
    description: "Utility bill or commercial lease that matches your registered office or workplace.",
  },
  {
    id: "manual_review",
    title: "Request a Matchbase review",
    description: "Ask our team to review your pack by hand — similar to SEEK company confirmation.",
  },
];

export const ACCEPTED_DOC_TYPES: { id: VerificationDocType; label: string; forMethods: VerificationMethod[] }[] = [
  { id: "asic_extract", label: "ASIC company extract", forMethods: ["business_documents"] },
  { id: "certificate_of_registration", label: "Certificate of registration", forMethods: ["business_documents"] },
  { id: "ato_correspondence", label: "ATO correspondence (not a public ABR printout)", forMethods: ["business_documents"] },
  { id: "bank_letter", label: "Business bank letter", forMethods: ["business_documents"] },
  { id: "utility_bill", label: "Utility bill to registered office", forMethods: ["business_documents", "address_proof"] },
  { id: "commercial_lease", label: "Commercial lease", forMethods: ["business_documents", "address_proof"] },
  { id: "liability_insurance", label: "Liability insurance schedule", forMethods: ["business_documents"] },
  { id: "industry_licence", label: "Industry licence", forMethods: ["business_documents"] },
  { id: "franchise_agreement", label: "Franchise agreement", forMethods: ["business_documents"] },
  { id: "government_id", label: "Government-issued photo ID", forMethods: ["director_identity"] },
];

export const REJECTED_DOC_HINT =
  "We don't accept ABR public printouts alone, blank templates, heavily redacted files with no matching name/ABN/address, or website screenshots.";
