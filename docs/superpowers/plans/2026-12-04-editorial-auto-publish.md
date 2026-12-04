# Piano: pubblicazione editoriale automatica su mandato

Spec approvata: `docs/superpowers/specs/2026-12-04-editorial-auto-publish-design.md` (105c530).
Il modello non pubblica mai: l'autorità passa dal click YubiKey a un mandato durevole
concesso da Mario. Pipeline worker/publisher/CAS/verifica invariata.

## Contratto interfaccia (pin)

- Job mandate: `authorization === "mandate-publish"`, `job.mandate = {id: /^[a-f0-9]{64}$/}`,
  `approval.by === "Mario Leone — delega automatica"` (em-dash U+2014).
  Tutti gli altri binding identici a `approve-publish`: `job.id = sha256(item_id:version:content_digest)`,
  `approval.version === job.version`, `approval.digest === content_digest`, `approval.at` ISO UTC.
- Job retract: `authorization === "retract"`, `job.id = sha256(item_id:retract:document_digest)`,
  perimetro singolo file `company/blog/<slug>.json`, CAS su SHA blob remoto (lettura + PUT con `sha`),
  verifica `digest(remote) === job.document_digest`, file finale in stato bozza
  (`published: false, publishedAt: null, approval: null`).
- Trailer commit auto-publish: `Editorial-Publication: <job.id>`, `Editorial-Mandate: <job.mandate.id>`,
  `Approved-Version: <version>`, `Agent-Session: editorial-publisher-<job.id>`.
  Commit retract: `retract(blog): <slug>` + `Editorial-Publication`/`Editorial-Mandate` (se presente)/`Agent-Session`.
- `publish.mjs prepare` accetta `approve-publish` (invariato, regressione vietata) e `mandate-publish`
  (valida forma `mandate.id` 64-hex; la revoca del mandato si verifica SOLO lato MissionControl).
- Lavori YubiKey manuali: percorso identico a oggi; 108 test node esistenti restano verdi.

## Sito (leoneconsulting.dev, ramo feat/editorial-auto-publish)

1. `scripts/editorial/publish.mjs`:
   - `prepare`: ramo autorità mandate (by-line mandato nel JSON pubblico) + commento: revoca verificata solo lato MC.
   - `submit`: trailer `Editorial-Mandate` solo per job mandate.
   - Nuova `retract(job, api, reconcileOnly)`: lettura remota, verifica digest, bozza, CAS PUT, idempotenza (replay → reused),
     branchRules prima della scrittura, `reconcile` in sola lettura.
   - `main`: comandi `retract` e `reconcile` dispatch per job retract.
2. Nuovo `tests/editorial-mandate.test.mjs`: mandate prepare/by-line/tamper, trailer commit, retract
   (CAS ok, replay, conflitto digest, id manomesso), regressione umana (by 'Mario Leone' rifiutato su mandate).
   `npm test` tutto verde.

## MissionControl (worktree MissionControl.worktrees/editorial-auto-publish, ramo feat/editorial-auto-publish)

1. Nuovo `agent/missioncontrol/editorial_mandate.py`:
   - Record `publication-mandate.json` nella state dir indurita `editorial-fido` (schema_version 1:
     id 64-hex, granted_by "Mario Leone", granted_at, scope fisso leoneconsultingch/leoneconsulting.dev main company/blog/,
     limits.max_publications_per_day 3, revoked/revoked_at/reason).
   - Hardening file: regolare, nlink 1, no 0o022, `O_NOFOLLOW`, size limit; proprietà = uid concedente
     (`MISSIONCONTROL_EDITORIAL_MANDATE_UID` se impostato, altrimenti uid corrente — dev mono-utente).
     Scelta da reportare: in dev non c'è separazione uid root/Mario, si usa il pattern più forte disponibile.
   - CLI `python -m missioncontrol.editorial_mandate grant|revoke|status`, grant/revoke atomici (tempfile+replace, 0o600).
   - Scanner public-safe: pattern mc-*, /mnt/nvme, /home/mario, 127.0.0.1:18000, archlinux.localdomain,
     DriveScuola, CGNAT 100.64.0.0/10, secret (ghp_/gho_/github_pat_/sk-/Bearer). Match → dettaglio troncato.
2. `agent/missioncontrol/editorial_publication.py`:
   - `enqueue_mandate(item)`: no YubiKey; validazione mandato attivo + rate limit 24h rolling + binding digest/version;
     job `mandate-publish` con `mandate.id`.
   - `enqueue_retract(item_id)`: job retract da ultimo job published (slug, document_digest, title); id = sha256(item:retract:digest);
     re-queue di job failed/cancelled; blocco se in-flight.
   - `valid_approval`: ramo mandate (mandato attivo non revocato + id coerente + rate limit + version/digest item coerenti,
     NO YubiKey); `approve-publish` invariato.
   - `valid_retraction(job, item, state)`.
   - Registro: status `retracted` ammesso; validazione job per autorizzazione (mandate/retract); catena
     `previous_document_digest` include i job retracted; view espone `authorization`.
3. `agent/missioncontrol/routers/editorial.py`:
   - Auto-enqueue dopo sync: gate scanner public-safe → rate limit; item bloccato resta pending con `auto_block`
     (codice + dettaglio); approval sintetica by "Mario Leone — delega automatica"; ordine lock store→authority
     (come guard_mutation). Nessun mandato → sync invariato (skip).
   - `POST /{item_id}/retract` con autorizzazione YubiKey → `enqueue_retract`.
4. `agent/missioncontrol/editorial_fido.py`: solo estensione whitelist `canonical_operation` per il path
   `/api/editorial/{item_id}/retract` (payload vuoto). Nessun'altra modifica.
5. `agent/missioncontrol/editorial_publisher_worker.py`:
   - Job queued: mandate → valid_approval senza fido; retract → valid_retraction.
   - Flusso retract: claim VCS → controllo finale → `node('retract')` → verifying → inspect → deploy-ready →
     verifica assenza pagine IT/EN (404 o titolo assente) → `retracted` + item torna pending/approval None.
   - `reconcile` dispatch per job retract (sola lettura).
6. Test `agent/tests/test_editorial_mandate.py` (nuovo) + estensioni fixture cross-language:
   `agent/tests/fixtures/editorial-site-publisher/` aggiornato al nuovo `publish.mjs` (manifest + digest pin nel test).

## Out of scope / hard

- Nessun push/PR/deploy; nessuna unit systemd; nessun grant reale del mandato.
- Nessuna modifica a `src/lib/blog.ts`, pagine .astro, i18n, vercel.json, `company/blog/*.json`.
- Nessuna nuova dipendenza npm/Python.
- Badge UI Redazione: esponiamo `authorization`/`auto_block` via API; il frontend badge resta fuori perimetro.

## Sequenza

1. Piano (questo file) → commit sito.
2. Sito: publish.mjs + test → `npm test` → commit.
3. MC: moduli + router + worker + test → pytest → refresh fixture dal commit sito → commit.
4. Rilascio claim VCS. Report.
