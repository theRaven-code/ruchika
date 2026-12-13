import { Suspense, lazy } from 'react'
import { getBirthdayState } from './countdown'
import type { Dedication } from './sky/SkyEngine'

const SkyViewer = lazy(() => import('./sky/SkyViewer').then((m) => ({ default: m.SkyViewer })))

const dedication: Dedication = {
  name: 'Ruchika',
  caption: 'counting every night until 14 December',
  celebration: { title: 'Happy Birthday, Maaa', caption: '14 December', stars: ['HAPPY BIRTHDAY', 'MAAA'] },
  verses: [
    'Maa,',
    "I don't remember loving someone this much than my parents and my leader",
    'I am not selling you hope',
    'I love you with every bits of my existence',
    "I respect the boundary you've set",
    'May the tears end with this year',
    'To our upcoming happiness and cheers',
    'We will march together',
    'Also Geminid meteor shower peaks overnight, watch them too'
  ],
  poyaWishes: [
    'Happy Poya, Ruchika',
    'May your fast be gentle, and your mind as still as this moon',
    "Rest when you're tired. I'll keep watch with the moon tonight",
    "Every full moon, I'm thinking of you",
  ],
  countdown: (when) => {
    const state = getBirthdayState(when)
    if (state.kind === 'birthday') return null
    const { days, hours, minutes, seconds } = state.parts
    return [
      { value: days, label: 'Days' },
      { value: hours, label: 'Hours' },
      { value: minutes, label: 'Minutes' },
      { value: seconds, label: 'Seconds' },
    ]
  },
}

export default function App() {
  return (
    <>
      <h1 className="sr-only">Night sky over IIT Mandi</h1>
      <Suspense fallback={<div className="sky-fallback" />}>
        <SkyViewer dedication={dedication} />
      </Suspense>
    </>
  )
}
