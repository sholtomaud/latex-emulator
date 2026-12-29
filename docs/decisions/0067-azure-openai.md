# 0067: Azure OpenAI, with a key

Status: accepted (December 2026). Part of #67. Builds on ADRs 0023 and 0065.

## Context

Universities and companies that pay for AI often have it as Azure OpenAI, and
tell staff to use only that. The issue also asks for signing in with the
institution's account, Microsoft 365 Copilot, Amazon Bedrock and Google
Workspace.

## Decision

- **A fifth provider, Azure OpenAI**, through Azure's OpenAI-compatible v1 API
  (`https://<resource>.openai.azure.com/openai/v1`, or
  `…services.ai.azure.com`). It needs no `api-version`, and it is the
  request the other OpenAI-compatible providers already send. The key goes in
  `api-key`, and the model is the name of a deployment.
- The user gives the resource's address. Whatever form the Azure portal
  showed it in becomes the v1 address.
- **The published app's CSP names `https://*.openai.azure.com` and
  `https://*.services.ai.azure.com`**, since each institution has its own host.
  - This is wider than the other entries: anyone can make a resource there,
    so injected code could send text to one. The CSP already allows services
    where anyone can have an account, such as Zenodo and OpenRouter, so this
    adds no new kind of risk. A private copy avoids it.
- **A policy can name the resources** (`assistant.azureResources`). Then the
  CSP has only those, and the first is filled in for the user. An address there
  may also be an API gateway of the institution's own.
- **A key only, for now.** Signing in with Microsoft needs the app registered
  with Entra ID, which only the maintainer can do. The v1 API takes the
  sign-in's token in place of the key, so the provider stays as it is.

## Consequences

- Whether Azure answers requests from web pages (CORS) isn't in the
  documentation we found, and we have no resource to try. If a resource
  refuses them, the app says it couldn't reach it and mentions CORS. An
  institution can then put a gateway that allows the app's address in front
  (Azure API Management has a policy for it) in its private copy.
- Azure Government and Azure in China use other hosts, which aren't allowed.
- Bedrock, Vertex, Copilot and sign-in stay open in #67.
