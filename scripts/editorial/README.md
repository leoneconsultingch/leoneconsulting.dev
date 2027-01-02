# Blog AI e agente editoriale MissionControl

## Formule matematiche nei paragrafi

Il corpo degli articoli supporta LaTeX con KaTeX durante la build: `\(x^2\)`
per formule nel testo, `\[E = mc^2\]` oppure `$$E = mc^2$$` per formule centrate.
Il singolo `$` rimane testo, così gli importi non diventano formule. Titoli,
sommari e metadati restano testo semplice. Nei JSON ogni backslash va raddoppiato:

```json
"La formula è \\(x^2\\). Segue \\[\\frac{a}{b}\\]."
```

HTML, MathML e font vengono serviti dal sito, senza CDN o script matematici nel
browser. Le formule larghe scorrono nel proprio spazio su mobile. Un delimitatore
non chiuso o una formula non valida interrompe la build: correggere prima della
pubblicazione. Il testo ordinario viene sempre escapato; i comandi KaTeX che
caricano risorse o abilitano HTML non sono autorizzati (`trust: false`).

Il renderer non modifica JSON o digest: aggiungere LaTeX a un articolo già firmato
è una modifica del contenuto e richiede la normale nuova revisione editoriale.

Il sito carica i JSON bilingui in `company/blog/`. Le pagine articolo IT/EN vengono
generate solo per contenuti approvati, pubblicati e con data non futura. La review
è legata al contenuto tramite SHA-256: una modifica successiva invalida la review.
Le bozze non hanno URL pubblici e non entrano nella sitemap. Gli indici vuoti sono
`noindex`.

## Consegna ChatGPT → MissionControl → bozza (import manuale)

`chatgpt-handoff.md` contiene il prompt da usare nella chat della rassegna.
La consegna usa il plugin `missioncontrol2` e il diario del solo progetto
`leoneconsulting.dev`. Non acquisisce la cronologia della chat. Il diario è una
inbox di prova: il tool esistente non autentica l'autore del report come task
ChatGPT, e il campo `producer` è una dichiarazione, non una prova di provenienza.

Dal processo locale Codex, Node >=24:

```bash
node scripts/editorial/inbox.mjs inspect <entry-id> --allow-pilot
EDITORIAL_STATE_DIR=/tmp/leone-editorial-inbox node scripts/editorial/inbox.mjs import <entry-id> --allow-pilot
```

`inspect` valida solo il report. `import` legge MissionControl via REST locale
(il comando standalone non ospita un client MCP), recupera le fonti HTTPS dagli
origin già dichiarati in `sources.json` e da `help.openai.com`, poi usa il launcher
Codex gestito. Le affermazioni del report non diventano evidenze. Una fonte non
recuperabile, incluso HTTP 403, viene esclusa; senza fonti il run fallisce prima
dell'inferenza. Il fetch conferma il testo recuperato, non la verità di ogni sua
affermazione: la verifica semantica rimane responsabilità della review.

Artefatti privati in `<state>/inbox/<hash-reportId>/`: report, evidenze, bozza,
anteprima e ricevuta con hash. La stessa consegna riusa i risultati senza altra
inferenza; un contenuto cambiato richiede un nuovo `reportId`. Gli URL già usati
da altri import completati nella stessa directory di stato vengono esclusi;
questa deduplicazione non comprende il flusso RSS giornaliero o le modifiche a una
pagina già vista. Per rivalutarla serve un percorso di revisione esplicito.
Il lock è condiviso con il runner RSS quando usano la stessa directory di stato.

L'import conserva `published=false` e `approval=null`, senza scrivere contenuti
nel sito. Le date di pubblicazione dichiarate nel report rimangono nel report
privato; nella bozza sono `null` finché non verificate. Il sito e l'anteprima
mostrano “Non indicata” / “Not specified”, senza inventare date. La data della
verifica deriva dal recupero effettivo, non dal report.

Questo comando **non installa timer** e non attiva sincronizzazioni Desktop/cloud.
La snapshot del runner già attiva non viene aggiornata. Il prossimo
collaudo deve partire dalla chat reale e produrre un ID restituito dal plugin.
Approvazione, import nel sito, build e deploy restano passaggi distinti.

## Flusso giornaliero

1. Il runner raccoglie gli ultimi sette giorni dai feed ufficiali in `sources.json`
   (OpenAI, Google AI, Hugging Face). Il registro è estendibile, non una copertura
   completa del mondo AI.
2. Salva rassegna ed evidenze in una directory privata fuori dal sito. Date della
   fonte e della verifica rimangono distinte; la data evento resta nulla quando
   non è verificabile.
3. **Codex**, tramite il launcher già gestito da MissionControl e il login esistente
   dell'account agente, prepara al massimo una bozza IT/EN per run. Default:
   `gpt-6.1-terra`, effort `medium`. Nessuna credenziale viene copiata nel runner.
4. Codex riceve le sole evidenze pubbliche via stdin. Esecuzione effimera, config
   personale esclusa, sandbox in lettura sola, shell, computer use, immagini,
   plugin, multi-agente e ricerca skill disabilitati. Il modello non pubblica.
   Eventi di azione inattesi fanno terminare il run.
5. Il runner verifica schema e riferimenti: gli URL citati devono appartenere alle
   evidenze recuperate. Forza `published=false`, `publishedAt=null`, `approval=null`.
6. MissionControl riceve titolo e riferimento al run nel diario. Mario legge le
   fonti e l'anteprima, corregge e approva. Solo dopo: import del JSON, build e
   workflow Git autorizzato. Il runner non committa, pusha o esegue deploy.

La prima bozza `computer-use-pilot.json` è stata preparata su fonti ufficiali del
26 ottobre 2026, verificate il 31 ottobre. È materiale da revisionare.

## Verifica senza inferenza

Node >=24 con TypeScript nativo. Nessuna nuova dipendenza.

```bash
EDITORIAL_STATE_DIR=/tmp/leone-editorial-check node scripts/editorial/run.mjs collect
npm test
npm run build
```

`collect` salva solo la rassegna: nessuna chiamata AI o scrittura al diario.
Fetch HTTPS limitato agli origin dichiarati, massimo tre redirect, 1 MB per risposta
e 15 secondi per richiesta. Deduplicazione URL e storico delle fonti già utilizzate.
La correttezza semantica resta oggetto della review umana.

## Attivazione Codex

Eseguire dall'account dedicato Codex già configurato da MissionControl, con login
esistente e user manager attivo:

```bash
node scripts/editorial/activate.mjs --check --backend codex
node scripts/editorial/activate.mjs --backend codex
```

Il controllo verifica launcher canonico, identità e login senza esporre credenziali.
L'attivazione installa una snapshot runtime immutabile fuori dal sito in
`~/.local/share/leone-editorial/releases/<digest>/`, le due unit e un drop-in con
backend e modello. Dopo verifica systemd avvia una rassegna reale. **Il timer viene
abilitato soltanto dopo il successo della prova.** La ricevuta con modello,
revisione e prossima scadenza è in `~/.local/state/leone-editorial/activation.json`.

Ogni giorno alle 09:00 Europe/Rome, jitter massimo 15 minuti, recupero run mancati. Il servizio mantiene `NoNewPrivileges`. Per Codex si usa la sandbox nativa in
lettura sola: i namespace filesystem delle unit utente rimappano il proprietario
root del registro e fanno rifiutare il launcher canonico. Il profilo Codex evita
quei namespace senza alterare il registro o i suoi controlli. Il controller scrive
lo stato privato e il client gestisce autenticazione/cache nel proprio account;
il modello ha strumenti disabilitati e sandbox in lettura sola.
Per la persistenza dopo logout/riavvio, il user manager deve avere lingering attivo.

Una generazione Codex per run, al massimo sei articoli, timeout di generazione
240 secondi e output complessivo limitato a 1 MB; servizio limitato a otto minuti.
Il consumo usa la disponibilità del login Codex: non è un tetto di spesa in valuta.
Un lock impedisce sovrapposizioni. Dopo una terminazione forzata, verificare che il
processo sia fermo prima di rimuovere manualmente `run.lock`.

Per aggiornare una snapshot generata in precedenza, con servizio e timer fermi:

```bash
node scripts/editorial/activate.mjs --upgrade --backend codex
```

Le configurazioni personalizzate non vengono sovrascritte. Le sostituzioni di
configurazioni riconosciute conservano un backup in `activation-backups/`.

Controllo e arresto della ricorrenza nello stesso account:

```bash
systemctl --user list-timers mc-ai-editorial.timer
journalctl --user -u mc-ai-editorial.service -n 30 --no-pager
systemctl --user disable --now mc-ai-editorial.timer
```

## Revisione e import esplicito

```bash
node scripts/editorial/run.mjs preview /percorso/candidato.json /tmp/revisione-blog.html
```

Anteprima HTML locale bilingue, senza script né risorse esterne. Dopo aver letto
il testo e verificato le fonti, acquisire il claim VCS del ramo e importare:

```bash
node scripts/editorial/run.mjs approve /percorso/candidato-revisionato.json /percorso/repo 'Mario Leone'
```

L'import registra data, revisore e hash; rifiuta articoli già pubblicati e file
destinazione con contenuto diverso. Per la bozza esempio già nel repo, usare lo
stesso file come candidato. Build, commit e push rimangono azioni separate.

## Backend gateway precedente

Il backend precedente resta disponibile solo su richiesta esplicita:

```bash
node scripts/editorial/activate.mjs --backend gateway --model '<modello abilitato>'
```

Richiede un account autorizzato al socket e una route cloud unica con credenziale
disponibile. Il default locale Ollama non è instradato dal gateway cloud. HTTP 429
viene riportato senza esporre il corpo del provider: i metadati non distinguono
rate limit e quota. Nessun fallback automatico a provider alternativi.

La generazione non-Codex è configurata con `EDITORIAL_BACKEND=gateway`,
`MISSIONCONTROL_GATEWAY_SOCKET` e `EDITORIAL_MODEL` nel drop-in locale. Non abilitare
contemporaneamente timer editoriali di account diversi.

## Consegna diretta e recupero errori

La snapshot include `delivery.mjs`. Installare prima l'ingresso MissionControl
compatibile; verificare patch e test prima dell'upgrade della snapshot. Il codice
sorgente modificato non cambia il runner già installato o il timer.

Ogni bozza è salvata prima della consegna. `delivery.json` registra pending,
failed oppure delivered e l'ID di coda. Timeout, HTTP non riuscito, redirect e
ricevuta non valida producono errore visibile nel journal e uscita non-zero;
nessun contenuto del provider viene registrato nell'errore. Al run successivo,
prima di raccogliere fonti o chiamare un modello, il runner ritenta la bozza
salvata con lo stesso ID. Lo stesso ID con contenuto diverso resta bloccato.
La history è aggiornata dopo conferma; un arresto prima del completamento viene
riconciliato senza creare una nuova proposta. Il diario non è un requisito di
successo della consegna; un suo errore compare come warning nell'esito del run.

Il canale crea soltanto bozze non approvate. Non registra né usa autorizzazioni
YubiKey, non invia decisioni e non esegue pubblicazione, commit o push.

## Pubblicazione da MissionControl dopo YubiKey

Il publisher `scripts/editorial/publish.mjs` è il consumer deterministico del sito.
Riceve dall'outbox privata del servizio soltanto un incarico approvato e verificato.
Non legge automaticamente le normali bozze dal diario e non esegue inferenza.
L'uso manuale di JSON non autenticati non è il flusso autorizzato.

Prepare verifica il digest e produce il JSON finale senza alterare il testo IT/EN.
Submit usa mc-gh per un solo percorso company/blog/<slug>.json sul repository
fisso; l'API GitHub effettua il commit e l'integrazione Vercel esistente esegue la
build. Non viene toccato il checkout di sviluppo o la sua cronologia GitButler.
La delega di Mario copre commit/push del solo articolo approvato con una NUOVA
azione Approva e pubblica con YubiKey. Non copre modifiche agli altri file.

Le protezioni di main vengono lette e rispettate anche per account admin; richieste
di PR/review/check non supportate bloccano l'operazione. Nessun force push.
Conflitti su uno slug esistente vengono fermati; un aggiornamento è ammesso solo
contro il documento precedente conosciuto e lo SHA remoto. Un timeout dopo PUT
richiede riconciliazione in sola lettura, mai un nuovo commit cieco.

Inspect legge la ricevuta del progetto Vercel atteso e il deployment Production
esatto. Il worker backend controlla anche il contenuto delle pagine pubbliche
italiana e inglese prima di indicare Pubblicato e mostrare i link in Redazione.
Non servono nuovi token Vercel o dipendenze npm per il publisher.

Il publisher installato usa publisher-owner.json root-owned con UID Mario e perimetro repository/ramo. La CLI di produzione e le scritture remote richiedono questa identità; la copia sorgente priva del file non concede una pubblicazione tramite JSON. `access-check` verifica solo in lettura accesso e collegamento Vercel.

### Catalogo editoriale del blog

La classificazione di presentazione è in `company/blog-editorial.json`, separata dagli articoli firmati in `company/blog/`. Per un articolo revisionato, aggiungere al catalogo una voce con lo stesso slug: `section` (`research`, `methods` o `applications`), `topics` (identificatori presenti nel registro bilingue `topicLabels` in `src/lib/blog-editorial.ts`), `format` (`paper-review`, `technical-note` o `application-analysis`; sono supportati anche `analysis` e `guide`) e `level` (`introductory`, `intermediate` o `advanced`). Il tempo di lettura viene calcolato dal testo nella lingua corrente. Il catalogo viene validato al caricamento e non modifica il contenuto né il digest approvato.

La pubblicazione continua a riguardare un solo JSON articolo: il publisher non aggiorna il catalogo. Un articolo pubblicato senza voce resta visibile nell'archivio completo, senza sezione assegnata; aggiungere la classificazione separatamente dopo verifica. Una voce nel catalogo non pubblica né rende visibile una bozza.

Per un nuovo argomento, aggiungere prima etichette italiane e inglesi al registro `topicLabels`: gli identificatori sconosciuti sono rifiutati. Le pagine di sezione e archivio permettono di filtrare per argomento e livello; senza JavaScript mostrano tutti gli articoli.

## Pubblicazione automatica su mandato

Con il mandato durevole concesso in MissionControl (CLI
`python -m missioncontrol.editorial_mandate grant`, eseguita da Mario), la
pubblicazione della bozza del runner non richiede il click YubiKey
sull'articolo: la consegna a `POST /api/editorial/deliver` (o l'import dal
diario via sync) esegue le gate al momento dell'arrivo, registra l'approval
sintetica “Mario Leone — delega automatica” e crea un incarico
`mandate-publish`. La revisione umana resta disponibile a posteriori con il
ritiro.

Gate e registro incarichi restano lato MissionControl: scanner public-safe
sul testo finale IT/EN e rate limit di 3 pubblicazioni automatiche su 24
ore. Un item bloccato resta pending con `auto_block` visibile in Redazione;
il percorso manuale YubiKey non è mai toccato. Le consegne di origine
`chatgpt-report` restano fuori dal percorso automatico.

Chi esegue cosa — invariato rispetto al flusso YubiKey:

- worker `mc-editorial-publisher` (MissionControl): oltre a
  `approve-publish` accetta gli incarichi con autorità `mandate-publish`,
  che richiedono `job.mandate.id` in forma valida e la by-line delegata del
  mandato; rifiuta gli incarichi mandate dopo la revoca.
- publisher `scripts/editorial/publish.mjs`: `prepare` valida le due
  autorità e la by-line; `submit` committa il solo
  `company/blog/<slug>.json` con lo stesso perimetro e CAS, aggiungendo il
  trailer `Editorial-Mandate: <id>` quando si pubblica su mandato;
  `retract` esegue l'incarico di ritiro riportando il file articolo a
  bozza (`published=false`, `publishedAt=null`, `approval=null`).
- Vercel: build e deploy, come per il percorso manuale; il worker verifica
  le pagine pubbliche IT/EN prima di dichiarare Pubblicato.

Revoca (kill switch): `python -m missioncontrol.editorial_mandate revoke`
in MissionControl. Consegna e sync smettono di auto-pubblicare, il worker
rifiuta gli incarichi mandate non ancora sottomessi; il ritiro resta
l'uscita di sicurezza per gli articoli già pubblicati.

## Watchdog della pipeline

Il watchdog orario in `watchdog/` (script + unit utente systemd) controlla
backend, supporto FIDO2, heartbeat del worker publisher, backlog `auto_block`
e consegna del runner: alle anomalie crea eventi calendario priorità alta su
MissionControl. Attivo dal 02/01/2027 dopo l'incidente di 13 giorni senza
allarmi; dettagli e installazione in `watchdog/README.md`.
