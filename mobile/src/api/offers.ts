import { useQuery } from "@tanstack/react-query";
import { api } from "./client";

export interface MyOffer {
  applicationId: string;
  orgName: string;
  jobTitle: string;
  offerId: string;
  revision: number;
  status: string;
  roleTitle: string;
  workplaceLabel: string;
  startDate: string;
  hoursPerWeek: number;
  payRateCents: number | null;
  contract: { contractId: string; status: string; content: string } | null;
}

export const OFFERS_KEY = ["candidate", "offers"] as const;

export function useMyOffers(enabled = true) {
  return useQuery({ queryKey: OFFERS_KEY, enabled, queryFn: () => api.get<{ offers: MyOffer[] }>("/candidate/offers") });
}
