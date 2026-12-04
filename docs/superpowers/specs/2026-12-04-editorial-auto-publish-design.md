# Pubblicazione editoriale automatica su mandato

Disegno approvato da Mario in chat il 4 dicembre 2026: quando il runner editoriale
crea l'articolo, l'agente pubblica da solo. Pubblicazione immediata, nessuna
attesa; la revisione umana resta disponibile a posteriori tramite ritiro.

- Rimane valido il principio del flusso attuale: il modello non pubblica mai.
  L'autorità passa dal click YubiKey "Approva e pubblica" a un mandato durevole
  concesso da Mario; tutto il resto della pipeline (worker, publisher, commit
  CAS, verifica build Vercel, verifica pagine IT/EN) resta quello esistente.

## Mandato durevole

- Record `publication-mandate.json` nella state dir indurita di MissionControl
  (stessa area di `publication-jobs.json`), schema_version 1.
- Campi: `id` (hash), `granted_by: "Mario Leone"`, `granted_at`, scope
  `{repo, branch, path_prefix}` fissato su `leoneconsultingch/leoneconsulting.dev`,
  `main`, `company/blog/`, `limits.max_publications_per_day: 3`, `revoked`,
  `revoked_at`, `reason`.
- La proprietà del file è l'identità del concedente (uid Mario, stesso pattern
  di `publisher-owner.json`): grant, revoca e stato via CLI dedicata eseguita
  come Mario (`python -m missioncontrol.editorial_mandate grant|revoke|status`).
- Revoca immediata: sync smette di auto-enqueuare, il worker rifiuta job non
  ancora sottomessi; il percorso manuale YubiKey resta sempre disponibile.
- Ogni job pubblicato sotto mandato cita `mandate.id` nella ricevuta e nel
  trailer del commit (`Editorial-Mandate: <id>`).

## Flusso end-to-end

1. Runner crea la bozza e la consegna al diario MissionControl (invariato).
2. `sync` importa l'item (invariato).
3. Nuovo blocco auto-enqueue: gate automatiche; se superate, approval sintetica
   e job `mandate-publish` nel registro pubblicazioni.
4. Worker esistente: `prepare` → claim VCS → `submit` (CAS) → build Vercel →
   `inspect` → verifica pagine IT/EN → "Pubblicato" in Redazione con badge
   "automatico/mandato".

## Gate automatiche

Ordine di esecuzione all'auto-enqueue; bloccano solo il percorso automatico,
mai quello manuale. Item bloccato = resta pending con errore visibile in
Redazione; Mario corregge e approva a mano se vuole.

1. Scanner public-safe sul testo finale IT/EN (titoli, sommari, sezioni,
   fonti): pattern specifici del contratto PUBBLICO-SAFE — utenze `mc-*`,
   `/mnt/nvme`, `/home/mario`, `127.0.0.1:18000`, `archlinux.localdomain`,
   `DriveScuola`, IP CGNAT/tailnet `100.64.0.0/10`, forme di secret (`ghp_`,
   `sk-`, PAT). Hit → item `blocked-public-safe` con dettaglio.
2. Rate limit: massimo 3 pubblicazioni automatiche su 24 ore rolling,
   contato sui job `mandate-publish` nel registro.
3. Schema e fonti: inherent (validazione runner + `validatePost` in `prepare`).

## Approval sintetica e by-line

- `approval = {by: "Mario Leone — delega automatica", at: <utc>, digest, version}`:
  il JSON pubblico dell'articolo dice la verità su com'è stato autorizzato.
- `publish.mjs prepare` accetta due autorità: `approve-publish` (umano,
  invariato) e `mandate-publish` (richiede `job.mandate.id` in forma valida e
  `approval.by` identico all'identità di pubblicazione del mandato).
- Binding `job.id = sha256(item_id:version:content_digest)` invariato; anche
  per il percorso mandato il digest del contenuto lega l'autorizzazione.

## Ritiro

- Azione "Ritira" in Redazione su item pubblicato → job di ritiro → worker →
  `publish.mjs retract` → commit del solo file articolo che riporta lo stato
  bozza (`published=false, publishedAt=null, approval=null`) con CAS sullo SHA
  remoto e perimetro scrittura identico al publisher.
- L'articolo sparisce dal sito; il file resta come bozza ripubblicabile con il
  percorso manuale. La catena `previous_document_digest` si aggiorna con il
  digest dello stato bozza scritto.

## Modifiche per repository

| Repo | File | Cosa |
|---|---|---|
| MissionControl | nuovo `editorial_mandate.py`; router `editorial.py` (auto-enqueue dopo sync, azione ritiro); worker `editorial_publisher_worker.py` (ramo mandato in `valid_approval`) | mandato, gate, ritiro |
| leoneconsulting.dev | `scripts/editorial/publish.mjs` + test node | autorità mandato, comando `retract`, trailer commit |

Schema del sito (`src/lib/blog.ts`): nessuna modifica — `approval.by` è testo
libero e lo stato bozza è già valido.

## Error handling

- Mandato revocato mid-flight: job non ancora sottomesso → cancelled; già
  committato → la verifica completa e il ritiro resta l'uscita di sicurezza.
- Gate fallita → item pending con errore; percorso manuale invariato.
- Fallimenti worker/publisher: stati esistenti (conflict, failed, unknown,
  reconciling) senza nuovi comportamenti.

## Test

- Pytest MissionControl: validazione mandato (grant, revoca, limiti, owner),
  scanner (pattern noti e falsi positivi tipici), rate limit, job di ritiro,
  ramo mandato di `valid_approval`.
- Node test sito: `prepare` con autorità mandato, comando `retract`, by-line;
  i 108 test esistenti restano verdi.

## Rollout

- Mandato concesso solo dopo test verdi su entrambi i repo.
- Prima pubblicazione automatica seguita a mano (commit, build, pagine).
- Kill switch: revoca del mandato; il flusso manuale YubiKey non cambia mai.

## Fuori ambito

- Modifiche allo schema `blog.ts` o alle pagine pubbliche del sito.
- Auto-publish delle consegne inbox (import manuale ChatGPT): resta con Mario.
- Aggiornamenti automatici di articoli già pubblicati: il percorso update
  resta quello attuale (approvazione esplicita).

## Addendum — Correzione 2026-12-04 (post-rollout)

Gap emerso dopo il rollout: il flusso del disegno assumeva la consegna del
runner al diario MissionControl con auto-enqueue su `sync`, ma il runner
RSS quotidiano reale consegna direttamente a `POST /api/editorial/deliver`
(`scripts/editorial/delivery.mjs`): l'item restava pending e nessuna
pubblicazione automatica avveniva. Il flusso principale era rotto.

Correzione (MissionControl, ramo `feat/editorial-deliver-autoenqueue`):
l'auto-enqueue è agganciato anche a `/deliver`. Alla consegna — nuova bozza
o revisione che risponde a una changes-request aperta — MissionControl
esegue le stesse gate del mandato e riporta l'esito nella ricevuta sotto
`auto` (campo extra compatibile con la validazione della ricevuta in
`delivery.mjs`). La re-delivery idempotenta (stesso `delivery_id` e stesso
digest) ritenta l'enqueue se l'item è ancora pending senza blocco attivo;
un `auto_block` attivo è lasciato al percorso manuale YubiKey. L'ingresso
loopback accetta quindi anche le revisioni (`parent_id`/`parent_version`)
validate da `deliver()` contro la richiesta ancora aperta; le consegne di
origine `chatgpt-report` restano escluse dal percorso automatico. Il flusso
`sync` dal diario conserva il proprio auto-enqueue.
