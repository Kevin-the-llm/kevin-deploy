# kevin-deploy

A Helm chart that runs Kevin, a self-hosted AI assistant for a household, on
your own Kubernetes cluster. The services themselves live in
[kevin-server](https://github.com/kevin-the-llm/kevin-server). This chart
runs a pinned release of their images.

## What gets installed

Always:

- **A chat server**: LibreChat (the default, with MongoDB for its data) or
  Open WebUI. See "Choosing the chat server" below.
- **memory-mcp**, the facts the household asks Kevin to remember.
- **errand-runner**, for errands, nudges, weather, music, maps, the app finder,
  timers, alarms and the Kevin app's API.

Optional, each turned on in your values:

| Part | Value | What you get |
| --- | --- | --- |
| Ollama | `ollama.enabled` (on by default) | Runs the chat model. Turn it off and set `ollama.externalUrl` to use your own |
| ComfyUI | `comfyui.enabled` or `comfyui.externalUrl` | Pictures, picture edits and short videos |
| Home Assistant | `homeAssistant.enabled` | Kevin's to-dos and calendar, quick house commands, voice mode, and Home Assistant's own tools |
| Kiwix | `kiwix.enabled` | Offline Wikipedia answers |
| ntfy | `ntfy.enabled` | Nudges and finished errands pushed to phones |
| Web search | `webSearch.enabled` | A private SearXNG for web answers |
| Kevin Email | `mail.enabled` | The mail service for the [Kevin Email](https://github.com/kevin-the-llm/kevin-email) app |
| Kevin Texts | `texts.enabled` | The secure chat relay and link previews for the [Kevin Texts](https://github.com/kevin-the-llm/kevin-texts) app |
| Group text | `texts.groupText.enabled` | Lets Kevin search one SMS group text |

Without Home Assistant, the house's weather needs a ZIP code set in the app.

## What you need

- A Kubernetes cluster with Helm 3, a default storage class and, for outside
  access, an ingress controller.
- An NVIDIA graphics card in the cluster for Ollama and ComfyUI, with the
  NVIDIA device plugin, unless you point Kevin at ones you already run.
  Ollama can run without a card (`ollama.gpu.enabled: false`), but slowly.
- A network plugin that enforces NetworkPolicy. MongoDB runs without a login
  and relies on it.

## Install

1. Make the Secret. Every value is a long random string except the ones
   noted:

   ```sh
   kubectl create namespace kevin
   kubectl -n kevin create secret generic kevin-secrets \
     --from-literal=MCP_TRUSTED_SECRET="$(openssl rand -hex 32)" \
     --from-literal=CREDS_KEY="$(openssl rand -hex 32)" \
     --from-literal=CREDS_IV="$(openssl rand -hex 16)" \
     --from-literal=JWT_SECRET="$(openssl rand -hex 32)" \
     --from-literal=JWT_REFRESH_SECRET="$(openssl rand -hex 32)"
   ```

   Add these keys when you turn the part on:

   | Key | Needed for |
   | --- | --- |
   | `WEBUI_SECRET_KEY` | Open WebUI: a random string |
   | `HA_TOKEN` | Home Assistant: a long-lived access token |
   | `SEARXNG_SECRET` | Web search: a random string |
   | `PUSH_TOPICS_JSON` | ntfy: each owner's topic and login (see below) |
   | `NUDGE_AGENT_ID`, `NUDGE_API_KEY` | Optional: friendlier nudge wording (see below) |
| `KEVINMAIL_STORE_KEY` | Kevin Email: the mail store's encryption key (see below) |
| `KEVINMAIL_LIBRECHAT_EMAIL`, `KEVINMAIL_LIBRECHAT_PASSWORD` | Optional: Kevin's own LibreChat login for mail help |

2. Write your values, for example `my-values.yaml`:

   ```yaml
   owners: [jane-doe, sam-doe]
   timeZone: America/Chicago
   ingress:
     enabled: true
     className: nginx
     host: kevin.example.com
     errandsHost: errands.example.com
     tlsSecret: kevin-tls
   ```

   Keep `errandsHost` (and the ntfy address) next to `host`, with only the
   first part changed: the Kevin Android app finds them that way.
   Use a domain that is yours. On a domain you share with strangers, such
   as `myhouse.duckdns.org`, the app would look for `errands.duckdns.org`,
   which is somebody else's, and send your login there.

   Make every account yourself (with Open WebUI: say yes only to people
   you know, and look at the email they typed). A person key is
   only the part of the email before the `@`, so an account with an owner's
   name there gets that owner's errands and memories, whatever comes after
   the `@`.

   `owners` are person keys: the part of each email before the `@`,
   lowercase, with any run of other characters made one `-`. Owners get
   errands, nudges, videos and the to-do tools. Everyone else gets the chat,
   memories and the phone tools.

3. Install:

   ```sh
   helm install kevin oci://ghcr.io/kevin-the-llm/charts/kevin \
     --version 0.3.1 --namespace kevin --values my-values.yaml
   ```

4. Download the chat model, if the chart runs Ollama:

   ```sh
   kubectl -n kevin exec deploy/kevin-ollama -- ollama pull gemma4:26b
   ```

Every setting, with what it does, is in
[charts/kevin/values.yaml](charts/kevin/values.yaml).

## Choosing the chat server

Set `chat.type` to `librechat` (the default) or `openwebui`.

| | LibreChat | Open WebUI |
| --- | --- | --- |
| Kevin, Kevin Texts and Kevin Email apps | Yes | No: the apps talk to LibreChat |
| Kevin's tools on the web page | On in every chat | Turn on per chat with the tools button |
| Editing a picture you sent | Yes | No: making new pictures works |
| Accounts | Made by hand | The first sign-up is the admin, who approves the rest |

With Open WebUI, a small Job builds an Ollama model named `kevin` with Kevin's
prompt on top of `chat.model`. It keeps retrying until that model is pulled.
Open WebUI support is new: please report what does not work.

## Accounts

With LibreChat nobody can sign up on the page. Make each person's account by
hand:

```sh
kubectl -n kevin exec -it deploy/kevin-librechat -c librechat -- npm run create-user
```

## Pictures and videos

ComfyUI needs these model files in its `models` folders. The first start of
the chart's ComfyUI installs ComfyUI itself into its volume, so copy the files
in after that:

| Folder | File |
| --- | --- |
| `diffusion_models` | `flux-2-klein-9b.safetensors` |
| `text_encoders` | `qwen_3_8b.safetensors`, `gemma_3_12B_it_fp4_mixed.safetensors` |
| `vae` | `flux2-vae.safetensors` |
| `checkpoints` | `ltx-2.3-22b-distilled-fp8.safetensors` |
| `latent_upscale_models` | `ltx-2.3-spatial-upscaler-x2-1.1.safetensors` |

Only owners may make videos, because a video takes minutes of the graphics
card.

## Offline Wikipedia

Download a Wikipedia `.zim` file from [Kiwix](https://library.kiwix.org) and
copy it into the `kevin-kiwix` volume under the name in `kiwix.zimFile`
(`wikipedia.zim` by default).

## Push messages

With `ntfy.enabled`, nobody can read or write a topic without a login. Make
one user and one private topic per owner:

```sh
kubectl -n kevin exec -it deploy/kevin-ntfy -- ntfy user add jane-doe
kubectl -n kevin exec deploy/kevin-ntfy -- ntfy access jane-doe jane-doe-topic rw
```

Then add `PUSH_TOPICS_JSON` to the Secret, one entry per owner key:

```json
{"jane-doe": {"url": "http://kevin-ntfy:8080/jane-doe-topic", "user": "jane-doe", "password": "..."}}
```

The app subscribes to the same topic with the same login.

## Friendlier nudges

Nudges work with plain wording. For friendlier sentences, the errand runner
can ask the chat server to reword them: a LibreChat agent with no tools, or
an Open WebUI model with no tools. Put its id and an API key in the Secret as
`NUDGE_AGENT_ID` and `NUDGE_API_KEY`. The chart does not make it yet.

## Kevin Email and Kevin Texts

Both apps need LibreChat as the chat server: they sign in with a LibreChat
login. The apps find their servers next to Kevin's address by swapping its
first part, so with `kevin.example.com` use:

```yaml
mail:
  enabled: true
  host: mail.example.com
  users: [jane.doe@example.com]
texts:
  enabled: true
  relayHost: secure.example.com
  linksHost: links.example.com
```

Make the mail store's key with the mail image and keep a copy offline. Mail
stored with a lost key cannot be read:

```sh
docker run --rm ghcr.io/kevin-the-llm/kevin-mail:0.1.1 python -m kevinmail.store.crypto
```

For Kevin's help with mail (summaries, draft replies), make a LibreChat
account for Kevin and put its login in the Secret as
`KEVINMAIL_LIBRECHAT_EMAIL` and `KEVINMAIL_LIBRECHAT_PASSWORD`. It uses the
`mail-helper` entry, which has no tools, because mail holds text strangers
wrote.

The web app is on the mail host too: open `https://mail.example.com` on a
computer and sign in with the Kevin login. The ingress sends `/v1/` to the
mail service and the rest to the web app, which passes sign-in on to
LibreChat itself, so no controller-specific rewrites are needed. Set
`mail.webApp: false` to leave it out.

### Group text

With `texts.groupText.enabled`, Kevin can search one SMS group text. Back up
a phone's texts with "SMS Backup & Restore" and sync the `sms-*.xml` files
into a volume you make yourself, then name its claim in
`texts.groupText.smsClaim`. The chart mounts it read-only. Only the person
keys in `texts.groupText.readers` may read the texts, and every message is
treated as untrusted text.

## Upgrading

Each chart version runs one kevin-server release, its `appVersion`. To try
another release without a new chart, set `kevinServer.version`.

## License

Apache License 2.0. See [LICENSE](LICENSE).
