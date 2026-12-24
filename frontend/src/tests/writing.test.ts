import { describe, expect, it } from 'vitest';
import { byRules, changes, countChanges, proofread } from '../lib/writing';

describe('Writing Tools without a model', () => {
  it('fixes common slips', () => {
    expect(proofread('i dont know  wether this is is ok , but teh meeting is on monday.')).toBe('I don’t know whether this is ok, but the meeting is on Monday.');
    expect(proofread("i should of recieved a email.it wasn't there.")).toBe("I should have received an email.it wasn't there.");
    expect(proofread('Lets meet for an hour. bring a umbrella and a user guide.')).toBe('Lets meet for an hour. Bring an umbrella and a user guide.');
  });
  it('leaves correct text alone', () => {
    for (const t of ['I had had enough of that that day.', 'Visit example.com or mail asha@example.com, e.g. tomorrow.', 'The iPhone, a one-off, costs $1,200 (approx. Rs. 99,000).', 'npm run build && node server.js', 'He said, “I’m fine.” Then he left.', 'an apple, a unicorn, an hour, a European', 'and the rest of it'])
      expect(proofread(t)).toBe(t);
  });
  it('changes the tone with rules', () => {
    expect(byRules('concise', 'In order to finish, we really need to make a decision prior to Friday.')).toBe('To finish, we need to decide before Friday.');
    expect(byRules('professional', "hey guys, i can't make it, thanks!")).toBe('Hello everyone, I cannot make it, thank you.');
    expect(byRules('friendly', 'Dear Asha, I am sorry. I will not be able to assist.')).toBe("Hi Asha, I'm sorry. I won't be able to help.");
    expect(byRules('professional', 'i dont know')).toBe('I do not know');
    expect(byRules('rewrite', 'anything')).toBeNull();
  });
  it('makes lists', () => {
    expect(byRules('list', 'Shopping: milk, bread and two eggs')).toBe('• Milk\n• Bread\n• Two eggs');
    expect(byRules('list', 'Call Ravi. Then book the train.')).toBe('• Call Ravi\n• Book the train');
  });
  it('shows what changed', () => {
    const d = changes('i dont know', 'I don’t know');
    expect(d.filter((p) => p.kind !== 'gone').map((p) => p.text).join('')).toBe('I don’t know');
    expect(d.filter((p) => p.kind !== 'new').map((p) => p.text).join('')).toBe('i dont know');
    expect(countChanges(d)).toBe(2);
    expect(countChanges(changes('same text', 'same text'))).toBe(0);
  });
});
