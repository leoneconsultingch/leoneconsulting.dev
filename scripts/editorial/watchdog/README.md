# Watchdog pipeline editoriale

Monitora la salute della pipeline di pubblicazione del blog e allarma sul
calendario MissionControl. Nato dopo l'incidente 20/12-02/01: worker
publisher giù 13 giorni in silenzio, 13 bozze accumulate senza allarmi.

## Che cosa controlla (ogni ora)

1. Backend MissionControl raggiungibile (127.0.0.1:18000).
2. Supporto FIDO2 disponibile (`/api/editorial/fido/status` → `available`):
   se assente, il percorso manuale YubiKey è rotto. Causa nota: venv del
   backend reinstallato senza extra `editorial`. Fix:
   `uv pip install --python .venv fido2==2.2.1` + restart missioncontrol.
3. Worker publisher vivo (`publicationCapability.enabled`): heartbeat
   `mc-editorial-publisher` < 180 s o preflight fallita.
4. Backlog `auto_block` > 3: gate del mandato che falliscono all'arrivo.
5. Nessuna consegna runner nelle ultime 26 ore (segnale priorità media).

All'anomalia: evento calendario alta/media priorità su `leoneconsulting.dev`,
deduplicato per titolo tra gli eventi aperti del giorno; ricreato ogni giorno
finché persiste. Uscita non-zero (visibile in journal).

## Installazione (sessione utente agente, es. mc-opencode)

Requisito: `Linger=yes` per la user session (sopravvive a reboot e logout).

```bash
cp mc-editorial-watch ~/.local/bin/
cp mc-editorial-watch.service mc-editorial-watch.timer ~/.config/systemd/user/
systemctl --user daemon-reload
systemctl --user enable --now mc-editorial-watch.timer
systemctl --user start mc-editorial-watch.service   # prova immediata
journalctl --user -u mc-editorial-watch.service -n 10 --no-pager
```

## Limiti

- Solo HTTP verso MissionControl in localhost; nessuna scrittura a parte
  calendario/diario via API pubblica. Nessun segreto nel codice.
- Il dedup per titolo è per giorno: un allarme persistente genera un evento
  nuovo al giorno, voluto come promemoria.
- Non verifica il deploy Vercel pagina per pagina: la pubblicazione effettiva
  è certificata dal worker MissionControl, non dal watchdog.

## Stato deploy

- Attivo dal 02/01/2027 nella sessione utente mc-opencode
  (timer orario, `OnBootSec=10min`, `OnUnitInactiveSec=1h`, `Persistent=yes`).
