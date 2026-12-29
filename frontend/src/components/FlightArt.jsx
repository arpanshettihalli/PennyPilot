import React, { useId } from 'react';

export function PilotMark() {
  return (
    <svg viewBox="0 0 44 40" width="42" height="38" fill="currentColor" aria-hidden="true">
      <path d="M1 10 42 1 16 20 1 10Zm16 15L42 1 30 38l-9-10-8 9 4-12Z"/>
    </svg>
  );
}

// Each instance can share the page with the tour dialog.
export function FlightArt({ className = '' }) {
  const id = useId();
  return (
    <svg className={className} viewBox="0 0 360 275" fill="none" aria-hidden="true">
      <defs>
        <linearGradient id={id + 'top'} x1="0" y1="0" x2=".55" y2="1">
          <stop stopColor="#ffdc92"/><stop offset=".42" stopColor="#ff972e"/><stop offset="1" stopColor="#ff4800"/>
        </linearGradient>
        <linearGradient id={id + 'wing'} x1=".2" y1="0" x2=".68" y2="1">
          <stop stopColor="#ffbc62"/><stop offset=".52" stopColor="#ff5c08"/><stop offset="1" stopColor="#eb3100"/>
        </linearGradient>
        <linearGradient id={id + 'fold'} x1="0" y1="1" x2=".8" y2=".35">
          <stop stopColor="#f44700"/><stop offset=".32" stopColor="#741303"/><stop offset="1" stopColor="#d72c03"/>
        </linearGradient>
        <path id={id + 'spark'} d="M0 -12Q1 -1 10 0Q1 1 0 12Q-1 1 -10 0Q-1 -1 0 -12"/>
      </defs>
      <path d="M7 250C51 272 107 205 69 196C30 187 59 272 148 189" stroke="#ff7a39" strokeWidth="2" strokeDasharray="4 7" strokeLinecap="round"/>
      <circle cx="7" cy="250" r="5" fill="#090909" stroke="#ff7630" strokeWidth="2"/>
      <path d="M74 71 340 18 164 126Z" fill={'url(#' + id + 'top)'}/>
      <path d="M164 126 340 18 171 202Z" fill={'url(#' + id + 'fold)'}/>
      <path d="m171 202 16-60L340 18Z" fill="#ff9f3c"/>
      <path d="M187 142 340 18 269 236Z" fill={'url(#' + id + 'wing)'}/>
      <path d="M74 71 340 18 187 142 269 236" stroke="#ffbc7c" strokeWidth="1.3" strokeLinejoin="round"/>
      <path d="M164 126 340 18" stroke="#ff8945"/>
      <use href={'#' + id + 'spark'} x="146" y="22" fill="#fff5e3"/>
      <use href={'#' + id + 'spark'} x="318" y="182" fill="#ff6d29"/>
      <use href={'#' + id + 'spark'} x="99" y="133" fill="#fff5e3"/>
    </svg>
  );
}
