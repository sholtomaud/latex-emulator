# Azure OpenAI

- **To:** the user's own resource, `<name>.openai.azure.com` or
  `<name>.services.ai.azure.com`; in a private copy, the addresses its policy
  names.
- **When:** only if the user chose Azure OpenAI in Assistant setup. It then
  takes the place of the other providers wherever a file here says “the
  provider the user chose”, at the same moments.
- **Sends:** what that file says, the deployment's name, and the user's key.
- **Why it is allowed:** ADR 0067.
