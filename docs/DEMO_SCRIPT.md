# Five-minute demo

## Before you start

- [ ] Run `npm run dev` and wait a minute, so the map and weather have loaded.
- [ ] Open **two windows**: a normal one and an Incognito one. They need to be separate, because each window holds one sign-in.
- [ ] **Window 1, citizen:** http://localhost:5190/signin, then click **Citizen**.
- [ ] **Window 2, admin:** http://localhost:5190/admin, then sign in.
- [ ] Open each screen below once, so the maps are saved.
- [ ] Have a backup video ready in case the internet or Gemini fails.

## The demo

**1. The problem (30 seconds)**

> "In a flood, people can't reach help, officers drown in repeated reports, and nobody knows which road is safe. SafeSOS connects all three. AI proposes, people decide."

**2. A citizen asks for help (60 seconds), window 1**

1. Show **Escape plan**: a walking route to an open shelter.
2. Open **SOS** and choose **Trapped person**.
3. Set the pin in **Bandra East**, near the saved home.
4. Type: `Water is rising, my grandmother cannot climb the stairs`. **Always type a description**, because the AI has nothing to read without one.
5. Send it. Point out that the screen says the server received it.

**3. The agent proposes, the officer decides (90 seconds), window 2**

1. Click **Command**, then **Approvals**.
2. Show the reason and evidence on the new card.

   > "Rules set the minimum priority. The AI can raise it, never lower it."

3. Click **Review and approve**.
4. Choose **Demo Responder A2**, even if another responder is suggested. A2 is the one linked to the admin account.
5. Add a note and approve.
6. Show window 1: **Who is coming** appears without a refresh.

**4. The responder (30 seconds), window 2**

1. Click **Responder** in the top bar.
2. Press each status button in turn. Window 1 follows live.

**5. It works offline (45 seconds), window 1**

> Use `npm run build`, then `npm run preview -w @safesos/web`, open http://localhost:4180 and click **Citizen** again for this step. Offline opening needs the finished build. Keep `npm run dev` running for the API.

1. Press F12, open **Network** and choose **Offline**.
2. Send another SOS. It says it is safe on the phone.
3. Go back online. It is delivered by itself.

**6. Official warning (30 seconds), window 2**

1. Open **Command**, then **Broadcast**.
2. Send a **drill** alert to Bandra East. Window 1 shows it across the whole screen.
3. Cancel the alert.

**7. Close (15 seconds)**

> "Live government alerts, real routes, three languages, and a person behind every decision."

## Questions judges may ask

| Question | Honest answer |
|---|---|
| Is this connected to 112? | No. It is a prototype. Every screen tells people to call 112. |
| Is Bluetooth mesh real? | No, it is a simulation and says so. Browsers cannot do it. A native app would be the next step. |
| What if the AI is wrong or down? | Rules set the minimum priority, and an officer decides. Without AI it still works. |
| Is the data real? | Alerts, weather, maps and routes are live. Shelters and crews are demo data. |
| Is risk predicted by machine learning? | No. It is an explained formula that shows every factor. |

## Afterwards

Resolve or close the test reports under **Incidents**, so they are not mistaken for real ones.
