import { useEffect, useState } from 'react';
// Step 1's boot shell. The consumer-first application replaces this placeholder in step 4.
export default function App() {
  const [info, setInfo] = useState(null);
  useEffect(() => { fetch('/api/info').then((r) => r.json()).then(setInfo).catch(() => setInfo(null)); }, []);
  return <main><h1>AI Control features: one PingAir day</h1><p>{info?.source === 'mock' ? 'Mock is ready. The chapter engine is being added.' : 'Checking the lab…'}</p></main>;
}
