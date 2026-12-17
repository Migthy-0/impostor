# Prevent accidental payment autofill
Branch: fix/text-input-privacy. Client-side input protection only.
## Specs
S1 “ayudame a revisar que los inputs esperen texto amor” — type text, inputmode text, nickname autocomplete and player-nickname name for both player names; autocomplete off for topics and answers.
S2 “por que que miedo que se cuele algo tan delicado” — block card-like numbers including spaces/hyphens before storing or sending; preserve Ale123, Jugador99 and Migthy-0. Cover names, lobby rename, Impostor themes including redeal, Subasta theme, both Basta answer screens. Use synthetic test data only.
## Tasks
T1 S2 shared guard, parent, 28407cd (2 checks passed)
T2 S1-S2 name and rename, worker, 23ef86c + 3744438 (name slice includes join tests)
T3 S1-S2 themes, worker, 3193795 (62 checks passed)
T4 S1-S2 answers, worker, b47547b (829 suite checks and build passed; independent review passed 166 checks and 4 probes)
## Log
L1 oye mamita, una cosa que probe en el telefono que me parece super delicado, cuando voy a escribir mi nombre [Image #1]  la opciones que me da son las tarjetas que tengo gurdadas, sabes lo que digo?
ayudame a revisar que los inputs esperen texto amor, por que que miedo que se cuele algo tan delicado
L2 si amor porfa, por que que miedo me dio cuando me dio la opcion de meter mi visa... fuck amor
