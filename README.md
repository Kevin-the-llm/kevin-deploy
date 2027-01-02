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
- **errand-runner**, for errands, reminders, the morning summary, weather, music,
  maps, the app finder, timers, alarms and the Kevin app's API.

Optional, each turned on in your values:

| Part | Value | What you get |
| --- | --- | --- |
| Ollama | `ollama.enabled` (on by default) | Runs the chat model. Turn it off and set `ollama.externalUrl` to use your own |
| ComfyUI | `comfyui.enabled` or `comfyui.externalUrl` | Pictures, picture edits and short videos |
| Home Assistant | `homeAssistant.enabled` | Kevin's to-dos and calendar, quick house commands, voice mode, and Home Assistant's own tools |
| Kiwix | `kiwix.enabled` | Offline Wikipedia answers |
| ntfy | `ntfy.enabled` | Nudges and finished errands pushed to phones |
| Inbox | `inbox.enabled`, on by default | Kevin remembers and reminds on his own, for each person who turns it on |
| Web search | `webSearch.enabled` | A private SearXNG for web answers. Kevin opens only pages his search found or, with LibreChat, a person linked |
| Kevin Email | `mail.enabled` | The mail service for the [Kevin Email](https://github.com/kevin-the-llm/kevin-email) app |
| Kevin Calendar | `calendar.enabled` | The calendar service and website for the [Kevin Calendar](https://github.com/kevin-the-llm/kevin-calendar) app |
| Kevin Tasks | `tasks.enabled` | The service and website for [Kevin Tasks](https://github.com/kevin-the-llm/kevin-tasks), a to-do app |
| Kevin Maps | `maps.enabled` | The map, search and directions for [Kevin Maps](https://github.com/kevin-the-llm/kevin-maps), all worked out at home, and its website |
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
  and relies on it. See "Network rules" below.

## Network rules

The chart closes Kevin's pods to each other (`networkPolicies.enabled`):

- Each part accepts calls only from the parts that need it. A pod of the
  release with no rule of its own accepts nothing
  (`networkPolicies.defaultDeny`).
- Outbound (`networkPolicies.egress`): the database, memories, group text
  and Kiwix reach nothing. Mail, the calendar, tasks, link previews, the map build and
  web search reach the internet, but no address in your home network or cluster.
  Kevin Email and Kevin Calendar also reach each other, for invitations.
- Kevin Maps sees where people go, so it never reaches the internet. Only its monthly
  map build and the download of its photos do, and they see no search and no trip.

- Web search goes through `web-guard`, the only part that may call the search
  tool. It refuses an address Kevin wrote himself, so a web page cannot make
  him send private facts out in a link. The words of a search still go out.
- The metrics port (9100) of Kevin Email, Kevin Calendar and Kevin Tasks is closed unless
  you name who may scrape it in `networkPolicies.metricsFrom`, for example your Prometheus
  namespace.

The outbound rules name address ranges, and clusters differ in how they
apply those. If mail, link previews or web search stop working after an
upgrade, or your mail server sits on your home network, set
`networkPolicies.egress: false`.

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
   | `RELAY_BUILDER_SECRET` | Only with `texts.builder.people`: at least 32 random characters |
   | `RELAY_SECURITY_SECRET` | Only with `texts.security.people`: at least 32 random characters, not the same as the builder's |
| `KEVINMAIL_STORE_KEY` | Kevin Email: the mail store's encryption key (see below) |
| `KEVINMAIL_LIBRECHAT_EMAIL`, `KEVINMAIL_LIBRECHAT_PASSWORD` | Optional: Kevin's own LibreChat login for mail help |
| `KEVINMAIL_GOOGLE_CLIENT_ID`, `KEVINMAIL_GOOGLE_CLIENT_SECRET` | Optional: your own client at Google, for "Log into Google" in Kevin Email and "Import from Google" in Kevin Calendar and Kevin Tasks. Set both or none (see below) |
| `KEVINCAL_STORE_KEY` | Kevin Calendar: the calendar store's encryption key (see below) |
| `KEVINCAL_LIBRECHAT_EMAIL`, `KEVINCAL_LIBRECHAT_PASSWORD` | Optional: Kevin's own LibreChat login for calendar help |
| `KEVINTASKS_STORE_KEY` | Kevin Tasks: the store's encryption key (see below) |
| `KEVINMAPS_STORE_KEY` | Optional: Kevin Maps' encryption key, for saved places (see below) |
| `KEVINMAPS_LIBRECHAT_EMAIL`, `KEVINMAPS_LIBRECHAT_PASSWORD` | Optional: Kevin's own LibreChat login for Ask Kevin in Kevin Maps |

2. Write your values, for example `my-values.yaml`:

   ```yaml
   owners: [jane.doe@example.com, sam.doe@example.com]
   timeZone: America/Chicago
   ingress:
     enabled: true
     className: nginx
     host: kevin.example.com
     errandsHost: errands.example.com
     tlsSecret: kevin-tls
   ```

   People type only `host` into the Kevin apps. The apps then read
   `https://<host>/.well-known/kevin`, which the chart serves, to learn
   where the errands, ntfy, mail, calendar, tasks, maps and link preview servers are. They
   never guess a name, so each of those can be any host you own.

   Make every account yourself (with Open WebUI: say yes only to people
   you know, and look at the email they typed). A person is known by the
   whole email address of their chat account, so the chat server must not
   let a stranger sign up with an address that is not theirs.

   `owners` are whole email addresses. Owners get errands, nudges, videos
   and the to-do tools. Everyone else gets the chat, memories and the phone
   tools.

3. Install:

   ```sh
   helm install kevin oci://ghcr.io/kevin-the-llm/charts/kevin \
     --version 0.8.5 --namespace kevin --values my-values.yaml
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
| Kevin, Kevin Texts, Kevin Email, Kevin Calendar, Kevin Tasks and Kevin Maps apps | Yes | No: the apps talk to LibreChat |
| Kevin's tools on the web page | On in every chat | Turn on per chat with the tools button |
| Editing a picture you sent | Yes | No: making new pictures works |
| Accounts | Made by hand | The first sign-up is the admin, who approves the rest |

Open WebUI makes the first person who signs up the admin, so sign up
yourself before anyone else can reach the page: install with
`ingress.enabled: false`, sign up through `kubectl port-forward`, then turn
the ingress on.

With Open WebUI, a small Job builds an Ollama model named `kevin` with Kevin's
prompt on top of `chat.model`. It keeps retrying until that model is pulled.
Open WebUI support is new: please report what does not work.

## Your own prompt

`chat.prompt` replaces Kevin's prompt, and `chat.mailPrompt` gives the Kevin
Email app its own. Kevin Calendar has a prompt of its own, which
`chat.calendarPrompt` replaces. All of them sit in your values file. To keep a prompt out of your
values (and out of git), put it in a Secret instead, with LibreChat:

```sh
kubectl -n kevin create secret generic kevin-prompts \
  --from-file=assistant=my-prompt.txt \
  --from-file=mail-helper=my-mail-prompt.txt
```

```yaml
chat:
  promptSecret: kevin-prompts
  promptVersion: "1"
```

`mail-helper` and `calendar-helper` are optional. LibreChat reads the Secret only when it starts, so
change `promptVersion` each time you change the prompts.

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
| `diffusion_models` | `flux2-dev-Q4_K_M.gguf` |
| `text_encoders` | `mistral_3_small_flux2_fp4_mixed.safetensors`, `gemma_3_12B_it_fp4_mixed.safetensors` |
| `loras` | `Flux_2-Turbo-LoRA_comfyui.safetensors` |
| `vae` | `flux2-vae.safetensors` |
| `checkpoints` | `ltx-2.3-22b-distilled-fp8.safetensors` |
| `latent_upscale_models` | `ltx-2.3-spatial-upscaler-x2-1.1.safetensors` |

FLUX.2 dev also needs two custom nodes in ComfyUI:
[ComfyUI-GGUF](https://github.com/city96/ComfyUI-GGUF), and with ComfyUI 0.28
[mistral_tokenizer_fix](https://github.com/JacobFrericks/ai-home-server-infra/tree/main/comfyui-nodes/mistral_tokenizer_fix).
That repository's `scripts/setup-flux.sh` shows where each file comes from.

On an RTX 3090, two pictures take about 100 seconds and four take about 3
minutes, which is as long as Kevin Texts waits. `comfyui.imageModel` sets the
number of pictures, and can name another model.

FLUX.2 dev fills a 24 GB card, and then most of the LoRA fails to load. The
chart's ComfyUI keeps 3 GB free when `lora` is set. Start your own ComfyUI with
`--reserve-vram 3`.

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

Then add `PUSH_TOPICS_JSON` to the Secret, one entry per owner, by their
email address:

```json
{"jane.doe@example.com": {"url": "http://kevin-ntfy:8080/jane-doe-topic", "user": "jane-doe", "password": "..."}}
```

The app subscribes to the same topic with the same login.

## Friendlier nudges

Nudges work with plain wording. For friendlier sentences, the errand runner
can ask the chat server to reword them: a LibreChat agent with no tools, or
an Open WebUI model with no tools. Put its id and an API key in the Secret as
`NUDGE_AGENT_ID` and `NUDGE_API_KEY`. The chart does not make it yet. With
LibreChat, put the same id in `chat.nudgeAgentId` too: LibreChat 0.9.0 and newer
refuse an agent that their config doesn't name, and nudges go back to plain wording.

## What Kevin reads on his own

The inbox runs by default, and reads nothing until a person turns on "Kevin's
memory" in an app's settings, with their own login. The helper beside LibreChat
sends it what people write to Kevin, and it drops the words of everyone who has it
off. Kevin reads the rest with no tools, saves lasting facts to that person's own
memories, and sets reminders for what a plan needs. Set `inbox.enabled: false` to
run without it.

Kevin Calendar, Kevin Email and Kevin Texts each have the same switch in their own
settings, off for everyone. Their servers send him coming events and new email. The
phone sends him new texts, only from the chats a person picks.

- Only what is written after the person turns it on, and never Kevin's own answers.
- Chats from a locked phone, temporary chats and LibreChat's helpers for mail,
  texts and the calendar stay out. So do secure and private text chats.
- Of the calendar he reads the coming events once when it is turned on, never past
  ones.
- What other people wrote waits for the person's yes before it becomes a memory.
- A message of more than 1000 letters counts as pasted: a fact in it waits for
  the person's yes.
- With `tasks.enabled` he also finds what the person still has to do. In their own
  words it goes to their list in Kevin Tasks at once. In somebody else's words it
  waits for a yes in the Kevin app.
- The switch is per person and per app: `GET` and `POST /api/switches` on
  `ingress.errandsHost`.

Give every person their own login first. List a login that several people use in
`inbox.sharedLogins`: Kevin saves nothing on his own for it. With ingresses of
your own, send `/api/items`, `/api/switches`, `/api/held` and everything under
`/api/memories` and `/api/not-useful` on the errands host to the inbox, port
9650. An errand runner image of your own must be built on kevin-server 0.3.20 or
later.

Before you rely on it, try made-up hostile texts on your own model. This saves
nothing: `kubectl exec deploy/kevin-inbox -- python try_reader.py`

## Kevin Email and Kevin Texts

Both apps need LibreChat as the chat server: they sign in with a LibreChat
login. The apps learn the mail and link preview hosts from
`/.well-known/kevin` on Kevin's address. For example:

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
docker run --rm ghcr.io/kevin-the-llm/kevin-mail:0.2.0 python -m kevinmail.store.crypto
```

For Kevin's help with mail (summaries, draft replies), make a LibreChat
account for Kevin and put its login in the Secret as
`KEVINMAIL_LIBRECHAT_EMAIL` and `KEVINMAIL_LIBRECHAT_PASSWORD`. It uses the
`mail-helper` entry, which has no tools, because mail holds text strangers
wrote.

With `mail.kevinCanAct: true`, people can ask Kevin in a chat to write or answer an
email. A card in the Kevin app on their phone shows the whole email, and they can
change it. Only their tap on Send sends it, with their own login. It needs Kevin Email
0.17.1 or newer, because an older one could send an email twice. Update the Kevin app
to 0.14.0 on every phone before you turn this on. Everybody in `mail.users` gets it.

With `mail.askInChat: true`, people can ask Kevin in a chat what their email says, like
"when does the plumber come?". The Kevin without tools reads the emails. The chat gets his
short answer, with links to the emails it came from. Mail marked as spam or phishing is
never used. The chat's Kevin also searches the web, and a web page could try to trick him
into asking about your email and putting the answer in a search. That is why this is off
until you turn it on. In Kevin Email itself, asking your inbox always works, without this.

Gmail works with an app password. To use Google's own sign-in in the Android
app instead, make a client at Google as Kevin Email's README says under
[Log into Google](https://github.com/kevin-the-llm/kevin-email#log-into-google).
Put its ID and secret in the Secret as `KEVINMAIL_GOOGLE_CLIENT_ID` and
`KEVINMAIL_GOOGLE_CLIENT_SECRET`, and restart the mail service.

The web app is on the mail host too: open `https://mail.example.com` on a
computer and sign in with the Kevin login. The ingress sends `/v1/` to the
mail service and the rest to the web app, which passes sign-in on to
LibreChat itself, so no controller-specific rewrites are needed. Set
`mail.webApp: false` to leave it out.

### Group text

With `texts.groupText.enabled`, Kevin can search one SMS group text. Back up
a phone's texts with "SMS Backup & Restore" and sync the `sms-*.xml` files
into a volume you make yourself, then name its claim in
`texts.groupText.smsClaim`. The chart mounts it read-only. Only the people
whose email addresses are in `texts.groupText.readers` may read the texts,
and every message is treated as untrusted text.

## Kevin Calendar

The calendar needs LibreChat too. For example:

```yaml
calendar:
  enabled: true
  host: calendar.example.com
  users: [jane.doe@example.com, sam.doe@example.com]
```

Make the store's key and keep a copy offline. Events stored with a lost key
cannot be read:

```sh
docker run --rm ghcr.io/kevin-the-llm/kevin-calendar:0.20.2 python -m kevincal.store.crypto
```

For Kevin's help with the calendar, put a LibreChat account's login in the
Secret as `KEVINCAL_LIBRECHAT_EMAIL` and `KEVINCAL_LIBRECHAT_PASSWORD`. It can be
the account that Kevin Email uses. It asks through the `calendar-helper` entry,
which has no tools.

With `calendar.kevinCanAct: true`, people can ask Kevin in a chat to add, move or
delete an event. The Kevin app on their phone does it with their own login and shows
a card with Undo. It asks first when other people see that calendar, or when several
events fit. Update the Kevin app to 0.13.0 on every phone before you turn this on.
Everybody in `calendar.users` gets it, and Kevin then no longer puts their events in
Home Assistant's calendar.

The website is on the calendar host. The ingress sends `/v1/`, `/feeds/`, `/dav/` and
`/.well-known/caldav` to the service and the rest to the website.

- **Importing files** needs a body size of 14 MB. The default annotation sets
  that for ingress-nginx. For another controller, set
  `calendar.ingressAnnotations`.
- **Secret addresses.** Anyone who has a path under `/feeds/` can read that
  calendar. The default annotation keeps those paths out of ingress-nginx's log.
  For another controller, set `calendar.feedsIngressAnnotations`.
- **Other calendar apps.** They sync over CalDAV at `/dav/`, with a password that
  each person makes in the calendar's settings. It needs Kevin Calendar 0.34.0 or newer.
- **Sign-in limits.** Set `calendar.ingressNetwork` to your cluster's pod network
  when that is not in `10.0.0.0/8`.
- **Calendars from hosts at home.** Name the hosts in `calendar.homeHosts` and set
  `networkPolicies.egress: false`, because the outbound rules close your home
  network.

## Kevin Tasks

The to-do app needs LibreChat too. For example:

```yaml
tasks:
  enabled: true
  host: tasks.example.com
  users: [jane.doe@example.com, sam.doe@example.com]
```

Make the store's key, put it in the Secret as `KEVINTASKS_STORE_KEY`, and keep a
copy offline. Tasks stored with a lost key cannot be read:

```sh
docker run --rm ghcr.io/kevin-the-llm/kevin-tasks:0.11.0 python -m kevintasks.store.crypto
```

The website is on the tasks host. The ingress sends `/v1/` to the service and the
rest to the website.

- **Kevin and the calendar.** With `tasks.enabled`, "add milk to my to-do list" and the
  morning summary use Kevin Tasks in place of the Home Assistant list. Kevin Calendar
  shows each person's own tasks between their events.
- **Tasks from an email.** With `mail.enabled` too, an open email in Kevin Email has an
  "Add to Kevin Tasks" button, and the task links back to the email.
- **Habitica.** Set `tasks.habiticaClient` to `<your Habitica user ID>-KevinTasks`. Each
  person can then log in with their own Habitica username and password in the app's
  settings. The server keeps the API token it gets, not the password. A repeating task
  becomes a Daily, so a missed one costs health. Their Habits get a tab of their own.
- **Backup.** Everything is in one file, `/data/kevintasks.db`, on the volume of the
  tasks service. Add that volume to your backup.
- **Import from Google.** The apps show it once the Secret has the Google client that
  Kevin Email uses too, `KEVINMAIL_GOOGLE_CLIENT_ID` and
  `KEVINMAIL_GOOGLE_CLIENT_SECRET`. [Kevin Tasks' README](https://github.com/kevin-the-llm/kevin-tasks#import-from-google)
  says how to make it. Bringing in one list can take two minutes. The default
  annotation lets ingress-nginx wait that long. For another controller, set
  `tasks.ingressAnnotations`.
- **Sign-in limits.** Set `tasks.ingressNetwork` to your cluster's pod network when
  that is not in `10.0.0.0/8`.

## Kevin Maps

The map app needs LibreChat too. For example:

```yaml
maps:
  enabled: true
  host: maps.example.com
  users: [jane.doe@example.com, sam.doe@example.com]
```

With `everyLogin: true` instead of `users`, everyone with a login at LibreChat may use it.
Then a new person in the household needs nothing but the login you make for them. A login
that several people share, like one for a screen on the wall, gets in too.

The website is on the maps host. The ingress sends `/v1/` to the service and the rest
to the website.

- **The first map.** The app is empty until the first build is done. Start it yourself,
  or wait for the 22nd of the month. With the release name `kevin`:

  ```sh
  kubectl create job first-map --from=cronjob/kevin-maps-build
  ```

  It downloads several gigabytes of public data for Iowa and its six neighbors, and takes
  about half an hour. Then the directions start by themselves.
- **Each month.** `maps.buildSchedule` says when a new map is made. It is tried before
  it is used: known searches and known trips have to work. If anything fails, the old
  map stays in use.
- **Photos from above.** `maps.satelliteSchedule` says when to look for newer photos of Iowa.
  The first download takes one or two days and 14 GB. When it is cut off, the next run goes
  on from there. The app shows its button for them when all are there. To start now:

  ```sh
  kubectl create job first-photos --from=cronjob/kevin-maps-satellite
  ```

  Set it to `""` for no photos.
- **Room.** The build may use 24 GiB of memory (`maps.buildMemory`), the directions 4 GiB.
  The volume (`maps.storage`) holds the map in use, the one before it, the next one in
  the making and the photos. The service, the directions, the build and the photo job share it,
  so the chart puts them on the same node.
- **Sign-in limits.** Set `maps.ingressNetwork` to your cluster's pod network when
  that is not in `10.0.0.0/8`.
- **No login for the map itself.** The map tiles are public data and need no login.
  Searches and directions do. Keep the maps host at home or behind your VPN.
- **Closed roads and traffic jams.** A small pod, `kevin-maps-traffic`, downloads closures,
  crashes, roadwork, winter roads and the speeds at road sensors from the Iowa DOT every
  five minutes. It asks for whole states and never sees a trip. Directions in Iowa and
  Minnesota then go around closed roads. It needs no key.
- **Saved places.** People can save places like home and work once the Secret has
  `KEVINMAPS_STORE_KEY`. Make the key, and keep a copy offline, because places stored
  with a lost key cannot be read:

  ```sh
  docker run --rm ghcr.io/kevin-the-llm/kevin-maps:0.39.2 python -m kevinmaps.store.crypto
  ```

  Restart the maps service after you add it. Sharing a trip or a place needs the key too,
  for the names. Without it, everything else works.
- **Ask Kevin.** Put a LibreChat login for the service in the Secret as
  `KEVINMAPS_LIBRECHAT_EMAIL` and `KEVINMAPS_LIBRECHAT_PASSWORD`. It can be the account that
  Kevin Calendar uses. It asks through the `maps-helper` entry, which has no tools, in
  temporary chats. Kevin sees only the sentence, and no position. With
  `homeAssistant.enabled`, people can also say it on the phone. The sound goes to the same
  speech program as in the Kevin app, and nobody keeps it. With `webSearch.enabled`, he can
  look up opening hours that the map lacks. Only the name and town of the business go to the
  search engines.
- **Backup.** Saved places are in one small file, `/store/places.sqlite`, on the
  `maps-store` volume. Add that volume to your backup. The map's own volume needs none:
  a build makes it again.

## Upgrading

Each chart version runs one kevin-server release, its `appVersion`. To try
another release without a new chart, set `kevinServer.version`.

### From chart 0.31.0 to 0.31.1

Nothing to change. Kevin Maps moves from 0.39.1 to 0.39.2. The job for the photos from above
waits while their server is down, for up to three days. Before, it gave up within minutes. A job that
still runs keeps the old way: delete it and start a new one, which keeps the photos that are there.

### From chart 0.30.3 to 0.31.0

LibreChat moves from 0.8.9 to 0.9.0, which fixes two known security flaws. If you use
friendlier nudges, set `chat.nudgeAgentId` to the `NUDGE_AGENT_ID` from your Secret, or they
go back to plain wording. Back up MongoDB and LibreChat's volume first. The chat is away for
about a minute, and 0.8.9 still works on the updated data.

### From chart 0.30.2 to 0.30.3

Nothing to change. Kevin Maps moves from 0.39.0 to 0.39.1. The monthly map build and the
photo job go on when a connection breaks. If a photo job of 0.39.0 still runs, delete it and
start a new one. It keeps the photos that are there:
`kubectl -n kevin create job kevin-maps-photos --from=cronjob/kevin-maps-satellite`

### From chart 0.30.1 to 0.30.2

Nothing to change. The images move to kevin-server 0.3.64. When Kevin finds something in a
text, the Kevin app opens Kevin Texts at that exact text. Older apps open the chat.

`inbox.db` gets one more column. Before you go back to an older image, run there:
`ALTER TABLE items DROP COLUMN text_ids`

### From chart 0.30.0 to 0.30.1

Nothing to change. Kevin Calendar moves from 0.34.0 to 0.37.0. People can print the days on
the screen, format descriptions and add a video call to an event. The first start goes through
every event once for the search. Older versions can't open the calendar's store after this,
so going back needs a backup from before.

### From chart 0.29.1 to 0.30.0

Kevin Maps moves from 0.38.0 to 0.39.0. It can show photos of Iowa from above, and a new job,
`kevin-maps-satellite`, downloads them. They need 14 GB on the maps volume and about 31
hours, the first time. For no photos, set `maps.satelliteSchedule` to `""`.

On a drive, Kevin Maps shows the speed limit. For the limit on most roads in Iowa, and for the
address of a spot on the map, make a new map, or wait for the next one:
`kubectl -n kevin create job kevin-maps-limits --from=cronjob/kevin-maps-build`

### From chart 0.29.0 to 0.29.1

Nothing to change. The images move to kevin-server 0.3.62. Kevin says where he found
a reminder, and the Kevin app opens the email, event or text it is from.

### From chart 0.28.1 to 0.29.0

Nothing to change. With the new `maps.everyLogin: true`, a new person can use Kevin Maps as
soon as you made their login, without an entry in `maps.users`. Kevin Maps moves from 0.31.0
to 0.38.0. In the list of people to share with, a name now goes after 30 days without use.
Right after the update the list is empty. Each person is back once they open the app.

### From chart 0.28.0 to 0.28.1

If you set `NUDGE_AGENT_ID` in your Secret, set `chat.nudgeAgentId` to the same id
before you move to LibreChat 0.9.0. Otherwise there is nothing to change.

### From chart 0.27.0 to 0.28.0

If you don't use the chart's ingress for Kevin Calendar, also send `/dav/` and
`/.well-known/caldav` to the calendar service. Otherwise nothing to change. Kevin Calendar
moves from 0.30.0 to 0.34.0. People can invite guests, attach files and sync with other
calendar apps. Kevin Email moves from 0.22.0 to 0.23.0. It offers "Add to calendar" on mail
with a flight, stay, table or ticket, and points out sent mail that nobody answered. The
older versions can't open either store after this, so going back needs a backup from before.

### From chart 0.26.0 to 0.27.0

Nothing to change. Owners can ask Kevin for a routine, like "every Sunday at 5, give me a
look at the week". He then sends the result to their phone. For a routine he sees only that
person's plans, to-dos, reminders and memories, the household's, and the weather, and he can't
change or send anything else. Stop one in the chat, or under "Kevin watches" in the app.
kevin-server moves from 0.3.58 to 0.3.60.

### From chart 0.25.0 to 0.26.0

Nothing to change. With Kevin Email and Kevin Tasks on, an open email has the button
"Add to Kevin Tasks", and the task links back to the email. Phones need Kevin Email 0.22.0
for the button, and Kevin Tasks 0.18.0 to open the email in the app. With an older Kevin
Tasks the link opens in the browser.

### From chart 0.24.1 to 0.25.0

Nothing to change. With Kevin Email on, `mail.askInChat: true` lets people ask Kevin in a
chat what their email says. It is off until you turn it on, and [Kevin Email and Kevin Texts](#kevin-email-and-kevin-texts)
says what to think about first. kevin-server moves from 0.3.52 to 0.3.58. With Kevin Tasks
on, "remind me every Friday at 5" now makes a reminder that repeats. Kevin also keeps the
debug logs that people send from Kevin Texts.

### From chart 0.24.0 to 0.24.1

Nothing to change. Kevin Tasks moves from 0.16.0 to 0.18.0. With Kevin Calendar on, people
can now also move and reopen their tasks from the calendar. Tasks can have tags, and lists
can be dragged into another order. Going back to 0.16.0 loses a task's tags when somebody
changes that task.

### From chart 0.23.1 to 0.24.0

Nothing to change. With Kevin Email on, the morning summary ends with the email that needs
each person: a count, up to three names and a few of Kevin's words. These lines can show on
a locked phone, as plans and reminders already do. They follow the **Daily briefing** switch
in Kevin Email, which is on unless a person turned it off. Kevin Email moves from 0.17.1 to
0.22.0, whose server also makes that briefing. kevin-server moves from 0.3.48 to 0.3.52,
where the server finds the date of "next Tuesday" for reminders. Kevin Email 0.17.1 can't open
the mail store after this, so going back needs a backup from before.

### From chart 0.23.0 to 0.23.1

Nothing to change. Kevin Calendar moves from 0.27.0 to 0.30.0. It adds tasks from Kevin
Tasks, a trash for deleted events, birthdays, your own colours and more time zones. Update
the server before you make birthdays: an older one keeps them as plain yearly events. 0.27.0
can't open the store after this, so going back needs a backup from before.

With Kevin Calendar's web app on, Kevin Email now gets its address. A newer Kevin Email
uses it to offer "Add to calendar" on mail with a flight or a table.

### From chart 0.22.2 to 0.22.3

Nothing to change. Files that people send to Kevin, like PDFs, are deleted after
`librechat.keepPictureDays` too, as pictures already were. The chat restarts once.

### From chart 0.22.1 to 0.22.2

Nothing to change. Kevin Tasks moves from 0.13.0 to 0.16.0. Its import from Google now
points out finished tasks that look like repeating ones, so people can set them up again.
Whoever imported before can import once more to see them, and nothing comes in twice.

### From chart 0.22.0 to 0.22.1

With Kevin Tasks on, first update Kevin Tasks to 0.16.0 and the Kevin app to 0.23.0 on
each phone. "Remind me at 5" then makes a task with a time, and Kevin Tasks rings for it in
place of the Kevin app. With older apps a reminder for the next hour can be missed. Somebody
who never opened Kevin Tasks still gets the reminder in the Kevin app, and reminders that are
already set ring there too. kevin-server moves from 0.3.47 to 0.3.48.

### From chart 0.21.4 to 0.22.0

Nothing to change. With Kevin Maps on, Kevin answers questions about an address or a
business from the map, for each person in `maps.users`. The Kevin app shows a card with
the map and the route. kevin-server moves from 0.3.46 to 0.3.47, and Kevin Maps from 0.30.0
to 0.31.0. LibreChat restarts once, for its new settings.

### From chart 0.21.3 to 0.21.4

Nothing to change. Kevin says "I" when he looks at or changes the calendar, to-dos,
reminders and email, and no longer talks as if another app does it. kevin-server moves from
0.3.45 to 0.3.46. LibreChat restarts once, for its new settings.

### From chart 0.21.2 to 0.21.3

Nothing to change. Kevin Maps moves from 0.28.1 to 0.30.0. People in the household can show
each other where they are, on a trip or for a while. The server keeps only the newest place of
each person, and only in memory, so a restart forgets it until the next report. The names need
`KEVINMAPS_STORE_KEY`, as the saved places do. The app needs 0.30.0 too.

### From chart 0.21.1 to 0.21.2

Nothing to change. Kevin Maps moves from 0.26.0 to 0.28.1. The arrival time during a trip
counts traffic jams, and "gas" finds only gas stations. Kevin understands sentences like
"I'm hungry". Towns can be found after the next map build, which runs once a month. To have
them sooner, start a build yourself on a day without one:
`kubectl -n kevin create job kevin-maps-towns --from=cronjob/kevin-maps-build`

### From chart 0.21.0 to 0.21.1

Kevin can look up what a person has on a day when they ask in the chat, from Kevin Calendar,
their reminders and their memories. LibreChat reads Kevin's tools only when it starts, so
restart it once after the upgrade:
`kubectl -n kevin rollout restart deployment -l app.kubernetes.io/name=librechat`

Kevin Calendar answers only for people who turned on Kevin's memory there. For people who
turned on Kevin's memory for their texts, Kevin now also asks about small plans with other
people, such as a dinner.

### From chart 0.20.1 to 0.21.0

Nothing to change. Kevin Maps moves from 0.15.0 to 0.26.0. It goes around a road that
closes during a trip, also in Minnesota, and tells about snow and ice in Iowa and five states
around it. It shows traffic jams on Iowa's freeways, from the Iowa DOT's road sensors. On
Android it opens addresses that you tap in other apps. With `homeAssistant.enabled`,
people can say a sentence to Kevin on the phone, also during a trip. With
`calendar.enabled`, "take me to the dentist" finds the address in Kevin Calendar, and "when
do I have to leave?" can set an alarm. Places show their opening hours after the next
monthly map build. With `webSearch.enabled`, the app can look up those that the map lacks.

### From chart 0.20.0 to 0.20.1

Nothing to change. ntfy moves from 2.39.0 to 2.41.0, with security fixes.

### From chart 0.19.0 to 0.20.0

With Kevin Maps on, there is a new small volume, `maps-store`, for saved places and
recent searches. To turn them on, add `KEVINMAPS_STORE_KEY` to your Secret. See
[Kevin Maps](#kevin-maps). Ask Kevin needs `KEVINMAPS_LIBRECHAT_EMAIL` and
`KEVINMAPS_LIBRECHAT_PASSWORD` there too. Everything else works without them. LibreChat
restarts once, for its new `maps-helper` entry.

Kevin Maps moves from 0.7.0 to 0.15.0. It can also search along the route while you
drive, for example for gas, food or a restroom, and it goes around closed roads in Iowa.
A new small pod, `kevin-maps-traffic`, asks the Iowa DOT for them. Restrooms and charging
stations come with the next map build.

### From chart 0.18.5 to 0.19.0

Nothing to change. Kevin Maps is a new part of the chart, and it stays off until you set
`maps.enabled`. See [Kevin Maps](#kevin-maps) before you do: it needs 100 GiB of disk and
up to 24 GiB of memory while it builds a map.

kevin-server moves from 0.3.36 to 0.3.41. It gets the dates of "today", weekdays and short
months right, and tells the apps where Kevin Maps is.

### From chart 0.18.4 to 0.18.5

Nothing to change. Kevin Tasks moves to 0.13.0, where Kevin's other services can read
tasks without a date and add to a list by its title. If you set `tasks.version`
yourself, that needs 0.13.0 or newer.

### From chart 0.18.3 to 0.18.4

Nothing to change. From now on, a new chart version restarts LibreChat and SearXNG only
when their settings or images change. This version restarts them one last time.

### From chart 0.18.2 to 0.18.3

SearXNG moves from 2026.7.11 to 2026.12.26. With web search on, set
`webSearch.contactUrl` to a web page or an address where people can reach you. The new
SearXNG shows it to Wikipedia, Wikidata and OpenStreetMap, and leaves them out without it.
Everything else stays the same.

### From chart 0.18.1 to 0.18.2

Nothing to change. MongoDB moves from 8.0.20 to 8.0.40.

### From chart 0.17.3 to 0.18.0

Kevin Calendar moves to 0.27.0 and Kevin Tasks to 0.12.0. Their "Import from Google"
now needs your own client at Google, so that nobody else's server can use it. Both
take the ID and secret that Kevin Email has: `KEVINMAIL_GOOGLE_CLIENT_ID` and
`KEVINMAIL_GOOGLE_CLIENT_SECRET`. If they are in your Secret, there is nothing to
change. Without them, the new apps hide the import. Upgrade the chart before the apps
on the phones. If you set `calendar.version` or `tasks.version` yourself, the import
needs these versions or newer.

### From chart 0.17.2 to 0.17.3

Nothing to change. ntfy moves from 2.11.0 to 2.39.0 and the web search helper from
2.6.0 to 2.15.0, both with security fixes. ntfy updates its database at the first
start, so copy the volume of the ntfy service before you upgrade if you may want to
go back.

### From chart 0.17.1 to 0.17.2

Nothing to change. The images move to kevin-server 0.3.36. With `tasks.enabled`,
Kevin now also puts what a person still has to do on their list in Kevin Tasks, for
everyone who has "Kevin's memory" on. See "What Kevin reads on his own". The
questions about other people's messages need a Kevin app newer than 0.15.0.

### From chart 0.17.0 to 0.17.1

Nothing to change. Kevin Tasks moves to 0.11.0, where a person connects Habitica
with their username and password. If you set `tasks.version` yourself, that needs
0.11.0 or newer. With an older one the app asks for an API token instead.

### From chart 0.16.2 to 0.17.0

Nothing to change. The chart runs Kevin Texts 0.10.0. If you run your own
security agent for your devices, `texts.security.people` lets those people chat
with it in Kevin Texts. The agent itself is not part of the chart. If you set
`texts.version` yourself, it needs 0.10.0 or newer.

### From chart 0.16.1 to 0.16.2

Nothing to change. Kevin Tasks moves to 0.9.1, which adds a tab for the Habits
of a connected Habitica account. If you set `tasks.version` yourself, the tab
needs 0.9.0 or newer. With an older one it says that it can't get the Habits.

### From chart 0.16.0 to 0.16.1

Nothing to change. Kevin Tasks moves to 0.8.0, which adds Habitica once you set
`tasks.habiticaClient`. See "Kevin Tasks". If you set `tasks.version` yourself,
Habitica needs 0.8.0 or newer.

### From chart 0.15.0 to 0.16.0

Nothing to change. Kevin Tasks, a to-do app, is off until you set `tasks.enabled`.
See "Kevin Tasks". The images move to kevin-server 0.3.35, and
Kevin Calendar to 0.25.0.

### From chart 0.14.0 to 0.15.0

The chart now runs Kevin Email 0.17.1 when you don't set `mail.version`. It was 0.2.1.
An older store is brought up to date by itself at the first start, and an older Kevin
Email can't read it after that, so back up the mail volume first. If you set
`mail.version` yourself, there is nothing to change.

Kevin can now write emails that wait for a tap on Send, once you set
`mail.kevinCanAct` (see "Kevin Email and Kevin Texts"). The images move to
kevin-server 0.3.32.

### From chart 0.13.0 to 0.14.0

With `calendar.kevinCanAct: true`, first update the Kevin app to 0.13.0 on every
phone. Kevin can now also move and delete events, and an older app shows nothing for
those. Without that setting there is nothing to do. The images move to kevin-server
0.3.31.

### From chart 0.12.1 to 0.13.0

Nothing to change. Kevin can now add events to people's own calendars, once you set
`calendar.kevinCanAct` (see "Kevin Calendar"). The images move to kevin-server
0.3.30, where Kevin asks before he keeps an important fact and drops the rest. His
own calendar in Home Assistant now refuses an event without a start time.

### From chart 0.12.0 to 0.12.1

Nothing to change. The images move to kevin-server 0.3.28, where emails, texts and
events from other people can't set a reminder to pay something. LibreChat moves to
0.8.9, Ollama to 0.40.26 and Kiwix to 4.0.0.

### From chart 0.11.1 to 0.12.0

Remove `errandRunner.nudgeHours`: the 6 AM and 5 PM nudges are gone. Reminders come
at their own time, and each person gets one short morning summary when their quiet
hours end. Kevin Calendar and Kevin Email can now send Kevin what he may remember,
once a person turns that on in the app. The chart runs Kevin Calendar 0.24.0. Kevin
Email needs 0.13.0 or newer, so set `mail.version` too. The images move to
kevin-server 0.3.27, where Kevin no longer misses plans in the new year.

### From chart 0.11.0 to 0.11.1

Nothing to change. Kevin Email can use Google's own sign-in once its two Google
keys are in the Secret (see "Kevin Email and Kevin Texts"). It needs Kevin Email
0.12.0 or newer, so set `mail.version` too.

### From chart 0.10.2 to 0.11.0

The inbox now runs by default, and Kevin's memory starts off for everybody. Each
person turns it on in the Kevin app's settings. With ingresses of your own, send
the inbox its paths (see "What Kevin reads on his own"). The images move to
kevin-server 0.3.25.

### From chart 0.10.1 to 0.10.2

The images move to kevin-server 0.3.24. A person can say that a reminder Kevin set
on his own was not useful, and he makes no more like it. With ingresses of your
own, send `/api/not-useful` to the inbox too.

### From chart 0.10.0 to 0.10.1

With LibreChat, Kevin now looks at a person's memories at the start of each chat,
also when you use prompts of your own. The first answer takes a little longer.
The images move to kevin-server 0.3.23, which lets people add and change memories
in the Kevin app.

### From chart 0.9.1 to 0.10.0

The chart can run the inbox. It is off until you set `inbox.enabled`. The images
move to kevin-server 0.3.22.

### From chart 0.9.0 to 0.9.1

Nothing to change. Kevin answers the calendar without thinking first, which
takes a second or two. The upgrade restarts LibreChat once. The chart runs
Kevin Calendar 0.20.2.

### From chart 0.8.12 to 0.9.0

Nothing to change. Kevin Calendar is off until you set `calendar.enabled`. See
"Kevin Calendar". The chart runs kevin-server 0.3.16.

### From chart 0.8.9 to 0.8.10

Kevin answers easy asks without thinking first, once the Kevin app on the phone
supports it. Set `chat.skipThinkingWhenEasy: false` to let him always think.

The errand runner now gets `OLLAMA_URL` from the chart. If you set it in
`errandRunner.extraEnv`, for `QUICK_MODEL` for example, remove it there. When
you run your own Ollama (`ollama.externalUrl`), the errand runner must be
allowed to reach it. Otherwise Kevin just keeps thinking.

The chart runs kevin-server 0.3.14.

### From chart 0.8.8 to 0.8.9

The default picture model is now FLUX.2 dev, and a request makes two pictures.
Put the files and custom nodes from "Pictures and videos" in place first.

To keep your old model, copy the whole `comfyui.imageModel` block from chart
0.8.8 into your values. Helm fills each key you leave out with the new default,
so a block with only `pictures`, for example, also moves to FLUX.2 dev.

The chart runs kevin-server 0.3.13. It moves a chat model that got stuck on the
CPU during a picture back to the graphics card, answers weather asks with a
card, and lets a locked phone use lights, timers and other safe devices.

### From chart 0.8.7 to 0.8.8

Nothing to change. The new `comfyui.imageModel.pictures` sets how many
pictures a request makes, and is still 4 when you set nothing. The chart runs
kevin-server 0.3.10.

### From chart 0.8.6 to 0.8.7

Nothing to change. If another program takes turns with Ollama on your graphics
card, set `mail.waitForSharedGpu: true` with Kevin Email 0.9.0 or newer. A new
mail then does not push that program off the card. When you run your own Ollama
(`ollama.externalUrl`), Kevin Email must be allowed to reach it.

### From chart 0.8.5 to 0.8.6

Nothing to change. The chart runs Kevin Texts 0.4.0. If you run your own
repair agent for the server, `texts.builder.people` lets those people chat
with it in Kevin Texts. The agent itself is not part of the chart. See
[builder-bridge](https://github.com/kevin-the-llm/kevin-texts#readme) for how
one connects.

### From chart 0.8.4 to 0.8.5

Nothing to change. The new `comfyui.imageModel` picks the picture model, and
keeps the model you had when you set nothing. The chart runs kevin-server
0.3.9. Its errand runner also sets plain timers and alarms without the chat
model.

### From chart 0.8.3 to 0.8.4

Nothing to change. With `texts.enabled`, `/.well-known/kevin` now lists the
secure chat relay (`texts.relayHost`) as `secure`, so Kevin Texts turns on
secure chat with one switch and no typed address. The chart runs
kevin-server 0.3.6 and Kevin Texts 0.2.6.

### From chart 0.8.2 to 0.8.3

Nothing to change. The chart runs kevin-server 0.3.5, Kevin Email 0.2.1 and
Kevin Texts 0.2.4. They have no code changes; their images and this chart
are the first with signed SLSA build provenance. Check one with
`gh attestation verify oci://ghcr.io/kevin-the-llm/IMAGE:VERSION --bundle-from-oci
--repo kevin-the-llm/REPO --signer-workflow kevin-the-llm/.github/.github/workflows/attest-oci.yml`.

### From chart 0.8.1 to 0.8.2

Nothing to change. To scrape Kevin Email's metrics, set
`networkPolicies.metricsFrom` to who may reach port 9100, for example
`[{namespaceSelector: {matchLabels: {kubernetes.io/metadata.name: monitoring}}}]`.
Empty, the default, keeps the port closed as before.

### From chart 0.8.0 to 0.8.1

Nothing to change. The new `throwawayStorage: true` is for test runs: every
part keeps its data in an empty folder that goes away with its pod, and the
chart makes no volume claims. Leave it off for a real install.

### From chart 0.7.2 to 0.8.0

Nothing to change. The errand runner is kevin-server 0.3.4, which can load
your own add-ons. To use them, set `errandRunner.image` to your image built
`FROM` Kevin's errand runner, and `errandRunner.extraEnv` to
`ERRAND_ADDONS` and the settings your add-ons need. Both are empty by
default.

### From chart 0.7.1 to 0.7.2

Nothing to change if the chart makes your Ingresses. If your own Ingresses
serve `ingress.host` and `ingress.errandsHost` (with `ingress.enabled:
false`), set `ingress.ownIngresses: true`. Without it, `/.well-known/kevin`
leaves out the errands server and video links have no address.

### From chart 0.7.0 to 0.7.1

Nothing to change. The new `chat.promptSecret` is off unless you set it. See
"Your own prompt".

### From chart 0.6.0 to 0.7.0

- **Household memories.** Only the people in `owners` can save, change or
  delete the facts everyone shares. Everyone still reads them and keeps
  their own personal memories.
- **Kevin Email 0.2.0.** Mail is kept under the whole email address. On its
  first start the mail service copies its store into a new file, so the
  mail volume needs room for a second copy. The old file stays as
  `kevinmail.db.before-owner-move`. Delete it once mail looks right. Two
  people in `mail.users` who shared one old key are not moved and add
  their accounts again.
- **Kevin Texts 0.2.3.** If people made secure chat accounts before Kevin
  Texts 0.2.0 and have not opened the app since, set
  `texts.oldAccountDomains` to your mail domain before you upgrade.
  Without it they get a new, empty account. Update the Kevin Texts app
  too: it now ties "the numbers are the same" to the exact key compared.

### From chart 0.5.x to 0.6.0

The chart adds outbound network rules. See "Network rules" if mail, link
previews or web search stop working.

### From chart 0.4.x to 0.5.0

People are now known by their whole email address, not the part before the
`@`. Before you upgrade:

- Change `owners` and `texts.groupText.readers` to whole email addresses.
  The chart stops with a message if an entry is not one.
- `PUSH_TOPICS_JSON` may keep its old keys, or use email addresses.

On the first start the errand runner moves each owner's errands and settings
to the new key, and the memory tool moves each owner's personal memories.
Two owners who shared one old key (the same name at two domains) are not
moved, because their data cannot be told apart. People who are not owners
keep the chat, but their old personal memories stay under the old key on
the memory volume until you list their email in `memory.movePeople`.

Secure chat accounts made before Kevin Texts 0.2.0 keep their short name.
Ask everyone to open Kevin Texts once after the upgrade, which ties that
name to their email address.

The Kevin apps from before this change still guess server names. Update
them together with the chart.

The chat config has a new `locked-phone` entry with no tools. The Kevin app
uses it, and the errand runner's weather-only door, while the phone is
locked. Everything else on a locked phone waits for the unlock.

## License

Apache License 2.0. See [LICENSE](LICENSE).
