{{/* The name every object starts with: the release name, then the part. */}}
{{- define "kevin.name" -}}
{{- printf "%s-%s" .root.Release.Name .part | trunc 63 | trimSuffix "-" -}}
{{- end -}}

{{/* Labels on every object. */}}
{{- define "kevin.labels" -}}
app.kubernetes.io/name: {{ .part }}
app.kubernetes.io/instance: {{ .root.Release.Name }}
app.kubernetes.io/part-of: kevin
app.kubernetes.io/managed-by: {{ .root.Release.Service }}
helm.sh/chart: {{ printf "%s-%s" .root.Chart.Name .root.Chart.Version }}
{{- end -}}

{{/* The labels a Service and a NetworkPolicy pick a part's pods by. */}}
{{- define "kevin.selector" -}}
app.kubernetes.io/name: {{ .part }}
app.kubernetes.io/instance: {{ .root.Release.Name }}
{{- end -}}

{{/* One of Kevin's own images, at the pinned kevin-server release. */}}
{{- define "kevin.image" -}}
{{- $version := .root.Values.kevinServer.version | default .root.Chart.AppVersion -}}
{{- printf "%s/%s:%s" .root.Values.kevinServer.registry .part $version -}}
{{- end -}}

{{/* An image from Kevin Email, Kevin Calendar, Kevin Tasks, Kevin Maps or Kevin Texts, at the version given. */}}
{{- define "kevin.appImage" -}}
{{- printf "%s/%s:%s" .root.Values.kevinServer.registry .part .version -}}
{{- end -}}

{{/* Kevin Email, Kevin Calendar, Kevin Tasks, Kevin Maps and Kevin Texts sign in with LibreChat logins. */}}
{{- define "kevin.appsNeedLibrechat" -}}
{{- if and (or .Values.mail.enabled .Values.calendar.enabled .Values.tasks.enabled .Values.maps.enabled .Values.texts.enabled) (not (include "kevin.isLibrechat" .)) -}}
{{- fail "mail, calendar, tasks, maps and texts need chat.type librechat" -}}
{{- end -}}
{{- end -}}

{{/* The address of a part's Service inside the cluster, without a port. */}}
{{- define "kevin.serviceHost" -}}
{{- printf "%s.%s.svc.cluster.local" (include "kevin.name" .) .root.Release.Namespace -}}
{{- end -}}

{{/* Ollama: the chart's own, or the one given in ollama.externalUrl. */}}
{{- define "kevin.ollamaUrl" -}}
{{- if .Values.ollama.enabled -}}
{{- printf "http://%s:11434" (include "kevin.serviceHost" (dict "root" . "part" "ollama")) -}}
{{- else -}}
{{- required "ollama.externalUrl is needed when ollama.enabled is false" .Values.ollama.externalUrl | trimSuffix "/" -}}
{{- end -}}
{{- end -}}

{{/* ComfyUI: the chart's own, the external one, or empty for none. */}}
{{- define "kevin.comfyuiUrl" -}}
{{- if .Values.comfyui.enabled -}}
{{- printf "http://%s:8188" (include "kevin.serviceHost" (dict "root" . "part" "comfyui")) -}}
{{- else -}}
{{- .Values.comfyui.externalUrl | trimSuffix "/" -}}
{{- end -}}
{{- end -}}

{{/* True when Kevin has picture tools: some ComfyUI is there. */}}
{{- define "kevin.imagesOn" -}}
{{- if include "kevin.comfyuiUrl" . -}}true{{- end -}}
{{- end -}}

{{/* True when the chat server is LibreChat. Stops on an unknown chat.type. */}}
{{- define "kevin.isLibrechat" -}}
{{- if eq .Values.chat.type "librechat" -}}
true
{{- else if ne .Values.chat.type "openwebui" -}}
{{- fail "chat.type must be librechat or openwebui" -}}
{{- end -}}
{{- end -}}

{{/* The chat server's part name: librechat or openwebui. */}}
{{- define "kevin.chatPart" -}}
{{- if include "kevin.isLibrechat" . -}}librechat{{- else -}}openwebui{{- end -}}
{{- end -}}

{{/* The chat server's address inside the cluster. */}}
{{- define "kevin.chatUrl" -}}
{{- $chat := dict "root" . "part" (include "kevin.chatPart" .) -}}
{{- if include "kevin.isLibrechat" . -}}
{{- printf "http://%s:3080" (include "kevin.serviceHost" $chat) -}}
{{- else -}}
{{- printf "http://%s:8080" (include "kevin.serviceHost" $chat) -}}
{{- end -}}
{{- end -}}

{{/* The chat server's port inside the cluster. */}}
{{- define "kevin.chatPort" -}}
{{- if include "kevin.isLibrechat" . -}}3080{{- else -}}8080{{- end -}}
{{- end -}}

{{/* The Kevin prompt: the user's own, or the chart's default file. */}}
{{- define "kevin.prompt" -}}
{{- .Values.chat.prompt | default (.Files.Get "files/kevin-prompt.txt") | trim -}}
{{- end -}}

{{/*
The entries of .list, lowercased, as a list. Stops the install unless each is
a whole email address: a short name would match nobody, without a word.
*/}}
{{- define "kevin.emailList" -}}
{{- $emails := list -}}
{{- range .list -}}
{{- if not (regexMatch "^[^@\\s]+@[^@\\s]+$" .) -}}
{{- fail (printf "%s must hold whole email addresses, like jane.doe@example.com. %q is not one." $.name .) -}}
{{- end -}}
{{- $emails = append $emails (lower .) -}}
{{- end -}}
{{- toYaml $emails -}}
{{- end -}}

{{/* The owners as one comma-separated list, the form the services read. */}}
{{- define "kevin.owners" -}}
{{- $emails := include "kevin.emailList" (dict "name" "owners" "list" .Values.owners) | fromYamlArray -}}
{{- join "," $emails -}}
{{- end -}}

{{/* The logins that several people use, as one comma-separated list. */}}
{{- define "kevin.sharedLogins" -}}
{{- $emails := include "kevin.emailList" (dict "name" "inbox.sharedLogins" "list" .Values.inbox.sharedLogins) | fromYamlArray -}}
{{- join "," $emails -}}
{{- end -}}

{{/* Everyone whose old memories move to their email: the owners and memory.movePeople. */}}
{{- define "kevin.peopleToMove" -}}
{{- $owners := include "kevin.emailList" (dict "name" "owners" "list" .Values.owners) | fromYamlArray -}}
{{- $others := include "kevin.emailList" (dict "name" "memory.movePeople" "list" .Values.memory.movePeople) | fromYamlArray -}}
{{- join "," (concat $owners $others) -}}
{{- end -}}

{{/* The pod-level security settings most parts share. */}}
{{- define "kevin.podSecurity" -}}
runAsNonRoot: true
runAsUser: 1000
runAsGroup: 1000
fsGroup: 1000
seccompProfile: {type: RuntimeDefault}
{{- end -}}

{{/* Kevin Maps' pods all run as its images' own user, which owns the maps. */}}
{{- define "kevin.mapsPodSecurity" -}}
securityContext:
  runAsNonRoot: true
  runAsUser: 10001
  runAsGroup: 10001
  fsGroup: 10001
  seccompProfile: {type: RuntimeDefault}
{{- end -}}

{{/* Puts Kevin Maps' pods on one node, because they share one volume. A pod counts
     as its own neighbor here, so the first one can start anywhere. */}}
{{- define "kevin.mapsOnOneNode" -}}
affinity:
  podAffinity:
    requiredDuringSchedulingIgnoredDuringExecution:
      - topologyKey: kubernetes.io/hostname
        labelSelector:
          matchLabels:
            app.kubernetes.io/instance: {{ .Release.Name }}
          matchExpressions:
            - key: app.kubernetes.io/name
              operator: In
              values: [maps, maps-routes, maps-build, maps-satellite]
{{- end -}}

{{/* The container-level security settings most parts share. */}}
{{- define "kevin.containerSecurity" -}}
allowPrivilegeEscalation: false
readOnlyRootFilesystem: true
capabilities: {drop: ["ALL"]}
{{- end -}}

{{/* A PersistentVolumeClaim of the given size. */}}
{{- define "kevin.volumeClaim" -}}
{{- if not .root.Values.throwawayStorage }}
apiVersion: v1
kind: PersistentVolumeClaim
metadata:
  name: {{ include "kevin.name" . }}
  labels:
    {{- include "kevin.labels" . | nindent 4 }}
spec:
  accessModes: [ReadWriteOnce]
  {{- if .root.Values.storageClass }}
  storageClassName: {{ .root.Values.storageClass }}
  {{- end }}
  resources:
    requests:
      storage: {{ .size }}
{{- end }}
{{- end -}}

{{/* A part's data volume: its claim, or an empty folder with throwawayStorage. */}}
{{- define "kevin.dataVolume" -}}
{{- if .root.Values.throwawayStorage -}}
emptyDir: {}
{{- else -}}
persistentVolumeClaim:
  claimName: {{ include "kevin.name" . }}
{{- end -}}
{{- end -}}

{{/* The shared secret every caller proves itself with, as an env entry. */}}
{{- define "kevin.trustedSecretEnv" -}}
- name: MCP_TRUSTED_SECRET
  valueFrom:
    secretKeyRef:
      name: {{ .Values.existingSecret }}
      key: MCP_TRUSTED_SECRET
{{- end -}}

{{/* How an app's service reaches the inbox, as env entries: an address and the
shared secret. `prefix` is what the app's own settings start with. */}}
{{- define "kevin.inboxEnv" -}}
- name: {{ .prefix }}_INBOX_URL
  value: {{ printf "http://%s:9650" (include "kevin.serviceHost" (dict "root" .root "part" "inbox")) | quote }}
- name: {{ .prefix }}_INBOX_SECRET
  valueFrom:
    secretKeyRef: {name: {{ .root.Values.existingSecret }}, key: MCP_TRUSTED_SECRET}
{{- end -}}

{{/* This home's one client at Google, for each app that asks there. Its keys are
named after the mail service, which had it first.
Usage: include "kevin.googleEnv" (dict "root" . "prefix" "KEVINCAL") */}}
{{- define "kevin.googleEnv" -}}
- name: {{ .prefix }}_GOOGLE_CLIENT_ID
  valueFrom:
    secretKeyRef: {name: {{ .root.Values.existingSecret }}, key: KEVINMAIL_GOOGLE_CLIENT_ID, optional: true}
- name: {{ .prefix }}_GOOGLE_CLIENT_SECRET
  valueFrom:
    secretKeyRef: {name: {{ .root.Values.existingSecret }}, key: KEVINMAIL_GOOGLE_CLIENT_SECRET, optional: true}
{{- end }}

{{/* Where Kevin's other parts reach Kevin Tasks. */}}
{{- define "kevin.tasksUrl" -}}
{{- printf "http://%s:8080" (include "kevin.serviceHost" (dict "root" . "part" "tasks")) -}}
{{- end -}}

{{/* Where Kevin Email reaches Kevin Calendar. */}}
{{- define "kevin.calendarUrl" -}}
{{- printf "http://%s:8080" (include "kevin.serviceHost" (dict "root" . "part" "calendar")) -}}
{{- end -}}

{{/* Where Kevin Calendar reaches Kevin Email. */}}
{{- define "kevin.mailUrl" -}}
{{- printf "http://%s:8080" (include "kevin.serviceHost" (dict "root" . "part" "mail")) -}}
{{- end -}}

{{/* Outbound rule: any address on the internet, none inside a home or cluster. */}}
{{- define "kevin.publicAddresses" -}}
- to:
    - ipBlock:
        cidr: 0.0.0.0/0
        except:
          - 0.0.0.0/8
          - 10.0.0.0/8
          - 100.64.0.0/10
          - 127.0.0.0/8
          - 169.254.0.0/16
          - 172.16.0.0/12
          - 192.168.0.0/16
    - ipBlock:
        cidr: ::/0
        except:
          - fc00::/7
          - fe80::/10
{{- end -}}

{{/* Outbound rule: name lookups, wherever the cluster's DNS runs. */}}
{{- define "kevin.dnsLookups" -}}
- ports: [{port: 53, protocol: UDP}, {port: 53, protocol: TCP}]
{{- end -}}

{{/*
A checksum of the settings in all ConfigMaps of one template, so that a pod restarts when they
change. Not of the whole file: the labels hold the chart version, which changes with every release.
*/}}
{{- define "kevin.configChecksum" -}}
{{- $template := include (print .root.Template.BasePath "/" .file) .root -}}
{{- $settings := list -}}
{{- /* fromYaml reads only the first document. */ -}}
{{- range $document := splitList "\n---\n" $template -}}
{{- $configMap := fromYaml $document -}}
{{- $settings = append $settings $configMap.data -}}
{{- end -}}
{{- $settings | toJson | sha256sum -}}
{{- end -}}
