"""Train MoveOn's mobile model from reviewed synthetic text. No network or passenger data."""
import json
from pathlib import Path
from itertools import product
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import LogisticRegression

HERE = Path(__file__).resolve().parent
# Independent requests per language per intent. Each row expands within its language.
seeds = {
    'search': [
        'find a ride|book a seat|need a taxi|show available rides|car for two seats|car ride tomorrow|need two seats|bike ride|shared car|car pool|find a bus',
        'ride chahiye|mujhe jana hai|bus book karo|gaadi dhundo|do seat chahiye|car se jana hai|do bande',
        'सवारी चाहिए|मुझे जाना है|बस बुक करो|गाड़ी ढूंढो'],
    'fare': [
        'cheapest option|compare fares|low price|how much does it cost',
        'sabse sasti|sasta kiraya|kitne paise lagenge|budget batao',
        'सबसे सस्ती|किराया कितना है|सस्ता सफर|कितने पैसे लगेंगे'],
    'publish': [
        'publish my ride|offer empty seats|post a trip|list my car',
        'ride daalni hai|seats khaali hai|ride publish karo|sawari bithani hai',
        'राइड डालनी है|सीट खाली है|सवारी ले जानी है|राइड प्रकाशित करो'],
    'track': [
        'track my ride|where is my driver|live location|driver arrival time',
        'driver kahan hai|gaadi kab aayegi|location dikhao|kitni der lagegi',
        'ड्राइवर कहाँ है|गाड़ी कब आएगी|लोकेशन दिखाओ|कितनी देर लगेगी'],
    'cancel': [
        'cancel my booking|cancel ticket|drop my reservation|cancel ride',
        'booking cancel karo|ticket hata do|ride radd karo|booking cancel karni hai',
        'बुकिंग रद्द करो|टिकट कैंसिल करो|राइड रद्द करनी है|बुकिंग कैंसल करो|यात्रा रद्द करें|ट्रिप रद्द करना है'],
    'payment': [
        'how to pay|payment failed|cash or upi|refund status',
        'payment kaise karu|paisa kat gaya|qr code dikhao|refund kab milega',
        'भुगतान कैसे करूं|पैसे कट गए|नकद या यूपीआई|रिफंड कब मिलेगा'],
    'change': [
        'change destination|update drop point|different dropoff|change my stop',
        'drop badalna hai|destination change karo|aage utarna hai|stop badlo',
        'मंजिल बदलनी है|ड्रॉप बदलो|आगे उतरना है|जगह बदलनी है'],
    'report': [
        'report a no show|make a complaint|passenger did not arrive|driver never came',
        'complaint karni hai|driver nahi aaya|passenger nahi aaya|shikayat karo',
        'शिकायत करनी है|ड्राइवर नहीं आया|यात्री नहीं आया|रिपोर्ट दर्ज करो'],
    'saved': [
        'my favourite routes|repeat my trip|saved routes|book again',
        'phir se book karo|purani ride dobara|saved route dikhao|roz wala route',
        'दोबारा बुक करो|पसंदीदा रास्ते|पुरानी यात्रा|रोज वाला रास्ता'],
    'bookings': [
        'my bookings|show my ticket|upcoming trips|pickup pin',
        'meri booking dikhao|ticket kholo|mera pin|bookings dikha do',
        'मेरी बुकिंग|टिकट दिखाओ|मेरी यात्राएं|पिकअप पिन'],
}
contexts = [
    ('|please|can you|help me|hello', '|for Delhi|for tomorrow|for my trip|please'),
    ('|bhai|yaar|suno|please', '|kal ke liye|abhi|please|Chandigarh wali'),
    ('|भाई|सुनो|कृपया|नमस्ते', '|कल के लिए|अभी|दिल्ली वाली|प्लीज'),
]

def dataset():
    rows = {}
    for intent, variants in seeds.items():
        for prompts, (before, after) in zip(variants, contexts, strict=True):
            for parts in product(before.split('|'), prompts.split('|'), after.split('|')):
                text = ' '.join(filter(bool, parts)).lower()
                assert rows.setdefault(text, intent) == intent
    return rows

def train():
    rows = dataset()
    assert len(rows) >= 2000
    vectorizer = TfidfVectorizer(token_pattern=r'[a-z0-9\u0900-\u097f]+', binary=True)
    x = vectorizer.fit_transform(list(rows))
    clf = LogisticRegression(C=4, max_iter=500, tol=1e-7).fit(x, list(rows.values()))
    # Store a feature per line so retraining diffs are reviewable.
    def encode(obj):
        return json.dumps(obj, ensure_ascii=False, separators=(',', ':'))
    weights = {word: [round(float(vectorizer.idf_[i]), 5), *clf.coef_[:, i].round(5).tolist()]
               for i, word in enumerate(vectorizer.get_feature_names_out())}
    body = ',\n'.join(encode(k) + ':' + encode(v) for k, v in weights.items())
    model = ('{"labels":' + encode(clf.classes_.tolist()) + ',"bias":' +
             encode(clf.intercept_.round(5).tolist()) + ',"features":{\n' + body + '}}\n')
    (HERE.parent/'src/assistant/model.json').write_text(model, encoding='utf8')
    print(len(rows), 'unique synthetic requests,', len(weights), 'features,', len(model.encode()), 'bytes')

if __name__ == '__main__':
    train()
