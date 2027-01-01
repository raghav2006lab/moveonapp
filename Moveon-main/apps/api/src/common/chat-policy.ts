import { BadRequestException } from '@nestjs/common';

// Reject even a single numeric fragment, so splitting digits across sends cannot help.
const words = new Set(('zero one two three four five six seven eight nine ten double triple dozen '+
  'shunya sunya ek teen tin chaar char paanch panch chhe chhah saat aath nau '+
  'ikk ik ikk do tinn panj chhe satt atth nau '+
  'शून्य एक दो तीन चार पांच पाँच छह छः सात आठ नौ दस '+
  'ਸਿਫ਼ਰ ਇੱਕ ਇਕ ਦੋ ਤਿੰਨ ਚਾਰ ਪੰਜ ਛੇ ਸੱਤ ਅੱਠ ਨੌਂ').normalize('NFKC').split(' '));
export function checkChat(body: string) {
  const s = body.normalize('NFKC').toLowerCase().replace(/\p{Cf}/gu, '');
  if (/[\p{N}@☎📞📱]|https?:|www\.|wa\.me|t\.me\//u.test(s)
    || s.split(/[^\p{L}\p{M}]+/u).some(token => words.has(token))
    || /(?:zero|one|two|three|four|five|six|seven|eight|nine){2}/.test(s.replace(/[^a-z]/g,'')))
    throw new BadRequestException('Keep contact details private. Send a message without numbers or links.');
}
