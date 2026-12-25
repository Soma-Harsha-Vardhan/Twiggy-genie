// Original illustration. Small repeated shapes add texture without external assets.
export function Plate() {
  return <svg className="plate" viewBox="0 0 560 360" aria-hidden="true">
    <defs>
      <linearGradient id="crisp" x2="0" y2="1">
        <stop stopColor="#ffc457"/><stop offset=".25" stopColor="#ffe594"/>
        <stop offset=".65" stopColor="#e99829"/><stop offset="1" stopColor="#ad4615"/>
      </linearGradient>
      <pattern id="dots" width="27" height="19" patternUnits="userSpaceOnUse">
        <path d="M2 3l4 1m9 7l2 1m5-9h1" stroke="#984513" opacity=".36" strokeWidth="2.4" strokeLinecap="round"/>
      </pattern>
    </defs>
    <g transform="rotate(-16 280 180)">
      <ellipse cx="282" cy="197" rx="237" ry="143" fill="#a13c12" opacity=".16"/>
      <ellipse cx="280" cy="184" rx="237" ry="143" fill="#bd5427"/>
      <ellipse cx="280" cy="174" rx="237" ry="143" fill="#fff9e6" stroke="#843818" strokeWidth="3"/>
      <ellipse cx="280" cy="174" rx="220" ry="129" fill="none" stroke="#dc6421" strokeDasharray="5 9" strokeWidth="5"/>
      <path d="M87 171 Q190 0 466 125 Q476 227 280 286 Q114 256 87 171" fill="#326650"/>
      {Array.from({length: 12}, (_,i) => <path key={i} d={`M${125+i*23} 162 l40 -65m-40 65l35 75`} stroke="#73905a" strokeWidth="2" fill="none"/>)}
      <g transform="translate(6 -4)">
        <path d="M97 106Q120 90 292 104L445 111Q484 150 454 200L106 195Z" fill="url(#crisp)" stroke="#8f4619" strokeWidth="3"/>
        <path d="M97 106Q120 90 292 104L445 111Q484 150 454 200L106 195Z" fill="url(#dots)"/>
        <path d="M137 161Q286 136 442 127" stroke="#bd641b" fill="none" strokeWidth="3"/>
        <ellipse cx="106" cy="150" rx="32" ry="46" fill="#ffda71" stroke="#9c4312" strokeWidth="3"/>
        <ellipse cx="105" cy="152" rx="24" ry="37" fill="#a5421b"/>
        <path d="M86 175q-10-29 12-26q10-28 25 1l-5 33q-19 20-32-8" fill="#ffb727"/>
        <path d="M93 157l8 4m11 6l6-7" stroke="#2d6241" strokeWidth="5"/>
      </g>
      {["#f9e4ad","#df531c","#88a357"].map((color,i) => <g transform={`translate(${178+i*99} ${i===1?253:234})`} key={color}>
        <ellipse cy="6" rx="47" ry="34" fill="#703d22"/>
        <ellipse rx="47" ry="34" fill="#fff8df" stroke="#873619" strokeWidth="2"/>
        <ellipse rx="39" ry="26" fill={color}/>
        <path d="M-26 -7 q18-11 25 9q-18 6-25-9 M-2 3 q0-21 23-18Q16 2-2 3" fill="#224e39"/>
        <path d="M9 9h4m8-6h2m-40 9h2m-7-26h2" stroke="#693721" strokeWidth="4" strokeLinecap="round"/>
      </g>)}
    </g>
    <g fill="#c94816"><path d="M53 37q4 30 30 30Q56 69 53 97Q49 69 23 67Q49 64 53 37"/><path d="M501 247q3 21 24 22q-22 3-24 26q-2-23-24-26Q499 267 501 247"/></g>
  </svg>;
}
