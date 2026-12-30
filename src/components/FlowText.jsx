import React from 'react';
import { ArrowLeft, ArrowRight, ArrowLeftRight } from 'lucide-react';

// Render application-authored directional text as consistent vector icons.
export default function FlowText({ text }) {
  if (typeof text !== 'string') return text;
  return text.split(/([←→↔])/u).map((part, index) => {
    const Icon = part === '←' ? ArrowLeft : part === '→' ? ArrowRight : part === '↔' ? ArrowLeftRight : null;
    return Icon ? <Icon key={index} aria-hidden="true" className="inline-block size-3.5 align-[-0.2em] shrink-0" /> : <React.Fragment key={index}>{part}</React.Fragment>;
  });
}
