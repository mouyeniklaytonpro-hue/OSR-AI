import { AGENT_PROFILES } from "../../../src/lib/agents";
import { agentPresentation as configuredPresentation } from "../../../src/lib/agent-presentation";

export const previewPresentation = {
  ...configuredPresentation,
  jarvis: {
    ...configuredPresentation.jarvis,
    name: "Adjoint de direction / coordination centrale",
  },
};

export const previewProfiles = AGENT_PROFILES;
