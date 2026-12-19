export function Parcel() {
  return <svg aria-hidden="true" className="parcel" viewBox="0 0 200 158">
    <defs>
      <linearGradient id="blue" x2=".8" y2="1"><stop stopColor="#76caff" /><stop offset="1" stopColor="#1454c5" /></linearGradient>
      <linearGradient id="edge" x2=".2" y2="1"><stop stopColor="#458afa" /><stop offset="1" stopColor="#093fa6" /></linearGradient>
      <linearGradient id="paper" x2=".4" y2="1"><stop stopColor="white" /><stop offset="1" stopColor="#d1e7ff" /></linearGradient>
    </defs>
    <g strokeLinejoin="round" strokeLinecap="round">
      <path fill="#16479a" d="M43 79 100 56 157 79 100 110Z" />
      <path fill="url(#blue)" d="m43 79-18-20 56-22 19 19m0 0 22-20 53 22-18 21" />
      <g transform="rotate(-15 78 60)">
        <rect x="52" y="18" width="57" height="79" rx="8" fill="url(#paper)" stroke="#bedafa" />
        <path d="M64 34h15m-15 12h32m-32 10h32m-32 10h18" stroke="#72a9f1" strokeWidth="4" />
      </g>
      <g transform="rotate(13 124 55)">
        <rect x="94" y="26" width="55" height="61" rx="10" fill="url(#paper)" stroke="#bad7f7" />
        <path d="M108 68V58m13 10V48m13 20V39" stroke="url(#edge)" strokeWidth="8" />
      </g>
      <path fill="url(#blue)" d="M43 79 100 102V150L47 126Q43 124 43 119Z" />
      <path fill="url(#edge)" d="M157 79 100 102V150L153 126Q157 124 157 119Z" />
      <path fill="#0c4dae" opacity=".34" d="m43 79 57 23 57-23v26l-41 19-16-22-17 22-40-16Z" />
      <path fill="#90ceff" stroke="#b8e2ff" d="M43 79 100 102 80 119 24 95Z" />
      <path fill="url(#blue)" stroke="#8dc8ff" d="M157 79 100 102 120 119 176 95Z" />
    </g>
  </svg>
}
