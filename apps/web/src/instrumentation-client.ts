import { analytics } from "@heycatch/sdk";

const projectKey = process.env.NEXT_PUBLIC_HEYCATCH_PROJECT_KEY?.trim();

if (projectKey) {
  analytics.init({
    projectKey,
    site: "landing",
    install: {
      framework: "nextjs",
      frameworkVersion: "16",
      agent: "other",
    },
  });
}
