import { parts } from '../lib/findingText';

/** A sentence about a finding, with its bold parts and times. */
export default function FindingText({ children }) {
  return parts(children).map(({ text, bold }, i) => (bold ? <strong key={i}>{text}</strong> : <span key={i}>{text}</span>));
}
