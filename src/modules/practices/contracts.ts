export interface OrganizationSummary {
  id: string;
  publicName: string;
  publicNameLatin?: string | null;
  legalName: string | null;
}

export interface PersonSummary {
  id: string;
  firstName: string | null;
  lastName: string | null;
  name: string;
  email: string;
}

