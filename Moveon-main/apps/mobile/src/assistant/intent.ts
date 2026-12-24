import model from './model.json';

export const help = {
  publish: [
    'Publish',
    'Offer a ride',
    'Enter your route, available seats and price. Review the details before publishing.',
    'अपना रास्ता, सीटें और किराया भरें। प्रकाशित करने से पहले जाँच लें।',
  ],
  track: [
    'Bookings',
    'Track a ride',
    'Choose your confirmed booking to see the driver’s location when sharing is active.',
    'बुकिंग खोलें। ड्राइवर के लोकेशन शेयर करने पर आप गाड़ी देख सकेंगे।',
  ],
  cancel: [
    'Bookings',
    'Review booking',
    'Select your trip and confirm cancellation there. Nothing has been cancelled.',
    'अपनी बुकिंग चुनें और वहीं रद्द करने की पुष्टि करें। अभी कोई बुकिंग रद्द नहीं हुई।',
  ],
  change: [
    'Bookings',
    'Open trip',
    'For an active ride, message the driver with your new stop. Review the extra fare before accepting.',
    'चलती राइड में ड्राइवर को नया स्टॉप चैट में बताएं। स्वीकार करने से पहले नया किराया देखें।',
  ],
  payment: [
    'Bookings',
    'Check payment',
    'Pay at drop-off. Your driver confirms cash. If UPI is available, wait for bank confirmation. If debited, do not pay again.',
    'उतरते समय भुगतान करें। नकद की पुष्टि ड्राइवर करेगा। यूपीआई पर पैसे कटने के बाद दोबारा भुगतान न करें।',
  ],
  report: [
    'Bookings',
    'Review missed ride',
    'For a missed pickup, open your booking to report it after a 10-minute wait. Drivers can report from Bookings → Published. Reports are reviewed.',
    'पिकअप छूटने पर 10 मिनट के बाद बुकिंग से रिपोर्ट करें। ड्राइवर प्रोफ़ाइल से रिपोर्ट करें। हर शिकायत की जाँच होगी।',
  ],
  saved: [
    'Profile',
    'Favourite routes',
    'Open Profile → Saved routes, reviews & alerts to search again. Availability and prices can change.',
    'प्रोफ़ाइल में पसंदीदा रास्ता चुनें। किराया और उपलब्धता बदल सकते हैं।',
  ],
  bookings: [
    'Bookings',
    'My bookings',
    'Open your booking to see details and your pickup PIN. Share it only when boarding the correct vehicle.',
    'बुकिंग खोलकर पिन देखें। सही गाड़ी में बैठते समय ही पिन बताएं।',
  ],
} as const;
export type Intent = keyof typeof help | 'search' | 'fare' | 'unknown';

// Binary TF-IDF and multinomial logistic regression. Same tokenizer and L2 normalization as train.py.
export function predict(input: string): Intent {
  const features: Record<string, number[]> = model.features;
  const words = new Set(input.toLowerCase().match(/[a-z0-9\u0900-\u097f]+/g) ?? []);
  const rows = [...words].filter((w) => Object.prototype.hasOwnProperty.call(features, w)).map((w) => features[w]);
  if (
    /^(do|दो|ek|one|two|teen|three|char|four|any time|kal|subah|today|tomorrow|please|karo|hai|mera|my|ride|ticket|booking)$/i.test(
      input.trim(),
    ) ||
    !rows.length
  )
    return 'unknown';
  const norm = Math.sqrt(rows.reduce((n, row) => n + row[0] ** 2, 0));
  const scores = model.bias
    .map((bias, i) => ({
      intent: model.labels[i] as Intent,
      value: bias + rows.reduce((n, row) => n + row[0] * row[i + 1], 0) / norm,
    }))
    .sort((a, b) => b.value - a.value);
  const confidence = 1 / scores.reduce((n, s) => n + Math.exp(s.value - scores[0].value), 0);
  return confidence >= 0.58 && scores[0].value - scores[1].value > 0.9 ? scores[0].intent : 'unknown';
}

// Only offer navigation. Neither classifier output nor speech can mutate a booking.
export function guidance(input: string) {
  if (/^(cancel|stop|reset|restart|start over)$/i.test(input.trim())) return;
  const intent = predict(input);
  if (
    intent === 'publish' &&
    !/publish|offer|empty|post|list|daal|dalni|khaali|khali|bithan|डाल|खाली|प्रकाशित|ले जानी/i.test(input)
  )
    return;
  if (intent === 'unknown' || intent === 'search' || intent === 'fare') return;
  if (intent !== 'report' && /\b(no|not|never|nahi|nahin|don.t)\b|नहीं|मत /i.test(input)) return;
  return help[intent];
}
