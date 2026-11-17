import type { CompanyProfile } from "./company-profile.js";

export const TEST_COMPANY_PROFILE = {
  id: "example-company",
  name: "Example Company",
  services: ["Consulting", "Professional training"],
  deliveryModel:
    "Test-only sample delivery model with specialist partners.",
  businessContext: {
    confirmedInformation: ["The example company coordinates sample projects."],
    hypotheses: [],
    missingInformation: ["Detailed services are not configured in this fixture."],
  },
} as const satisfies CompanyProfile;

export const SECOND_TEST_COMPANY_PROFILE = {
  id: "another-example",
  name: "Another Example",
  services: ["Vehicle rental"],
} as const satisfies CompanyProfile;
