# MoveOn Assistant

Open **Ask MoveOn AI** on Home. Speak, type or tap an answer. The microphone starts only after an explicit tap and permission. Check the transcript and tap Send. Hindi mode uses hi-IN for recognition and speech, with Hindi trip questions. Read aloud is optional. Speech recognition may use the device provider’s servers. MoveOn keeps the draft in memory and sends structured search fields to the API. There is no chat logging or passenger-based training in this feature.

Try **Hisar se Chandigarh kal subah taxi, 2 seats**. Without a backend this shows a labelled example for tomorrow. Connected builds search real listings within 25 km of the supported city centres. Times are IST. An exact time starts a 60-minute window ending no later than midnight. Tap any collected detail to replace it. Select a result by tapping it or sending “first ride”. Only the ordinary checkout can reserve seats and initiate payment. The assistant cannot pay, cancel or issue refunds.

## Training and evaluation

The transport classifier in apps/mobile/src/assistant/transport.ts fits an IDF-weighted nearest-neighbour model at startup from labelled examples. It has five transport classes and no generative model or external AI key. Add reviewed, anonymous examples to the correct label. Avoid generic tokens that also occur in dates, numbers or place names. Check conflicting examples across modes. Unknown or conflicting modes should prompt a choice. The trip parser uses city aliases, calendar rules and seat limits separately.

Run npm test -w @moveon/mobile for the conversation tests. Add held-out sentences to test/assistant.test.ts before changing examples. Run npm test and npm run lint at the workspace root. The API journey test exercises the inclusive start and exclusive end of a search window. Deploy the updated API for filtering before pagination. The mobile app also checks returned dates and times locally.

Use fresh native builds for speech support. Test microphone denial, a noisy transcript, editing the destination, switching languages, a sold-out ride and returning from checkout. Recorded speech and real payments are outside the automated tests.
