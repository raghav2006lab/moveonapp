# MoveOn intent model

Run from apps/mobile in an isolated Python environment.

    python -m pip install numpy==2.3.5 scikit-learn==1.8.0
    python training/train.py
    npm test
    npm run lint

The trainer expands 132 hand-written prompts with language-specific prefixes and endings into 3,300 synthetic examples. These variations are closely related. The separate phrase tests are regression checks, not an estimate of accuracy on real riders. Review new phrases, remove identifying information and add them to the appropriate seed list. Keep test phrases separate. Retrain, review the JSON diff and rebuild the app. No chat collection or automatic training occurs.

The app scores ten intents locally using the bundled binary TF-IDF weights and logistic regression. No Python, pretrained model or external AI API is needed at runtime. Voice input requires device support for offline recognition. Read-aloud uses the platform speech engine.

Trip details stay in the current screen state. City matching uses the app's city list. Live inventory requires the MoveOn search API. Prices compare the returned matches for all requested seats. Other tasks offer directions to existing screens. The model cannot publish, charge, book, cancel or submit a complaint by itself.
