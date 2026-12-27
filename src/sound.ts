import toy from './toy.wav'

// Offsets and durations in seconds. One decoded clip serves every turn,
// including the second click of a quick half turn.
const cues={
  pick:[0,.10], turn:[.10,.14], undo:[.24,.16], stop:[.40,.22], done:[.62,.83]
} as const
const key='magic-snake-36:sound'
const volumeKey='magic-snake-36:volume'
export let soundEnabled=true
export let soundVolume=100
try {
  soundEnabled=localStorage.getItem(key)!=='off'
  const saved=Number(localStorage.getItem(volumeKey)||100)
  if(Number.isInteger(saved) && saved>=0 && saved<=100)soundVolume=saved
} catch {}

let context:AudioContext|undefined
let output:GainNode|undefined
let sample:Promise<AudioBuffer>|undefined
let playing:AudioBufferSourceNode|undefined
let latest=0

function silence(){
  latest++
  playing?.stop()
  playing=undefined
  context?.suspend().catch(()=>{})
}
document.addEventListener('visibilitychange',()=>{if(document.hidden)silence()})

export function setSoundEnabled(value:boolean){
  soundEnabled=value
  try { localStorage.setItem(key,value?'on':'off') } catch {}
  if(value)playSound('turn')
  else silence()
}

export function setSoundVolume(value:number){
  soundVolume=value
  try { localStorage.setItem(volumeKey,String(value)) } catch {}
  if(value)playSound('turn')
  else silence()
}

export async function playSound(cue:keyof typeof cues){
  if(!soundEnabled || !soundVolume || document.hidden || !window.AudioContext)return
  const id=++latest
  try {
    // Open the audio device from a user gesture, before any network wait.
    const audio=context??=new AudioContext()
    // Cold device setup can be synchronous. Only time the asynchronous wait.
    const requested=performance.now()
    const ready=audio.state==='running'?undefined:audio.resume()
    sample??=fetch(toy).then(r=>r.arrayBuffer()).then(data=>audio.decodeAudioData(data))
    const [buffer]=await Promise.all([sample,ready])
    // Discard superseded taps and late responses after an interruption.
    if(id!==latest || performance.now()-requested>500 || audio.state!=='running')return
    playing?.stop()
    if(!output){
      output=audio.createGain()
      output.connect(audio.destination)
    }
    output.gain.value=soundVolume/100
    playing=audio.createBufferSource()
    playing.buffer=buffer
    playing.connect(output)
    playing.start(0,...cues[cue])
  } catch {
    // Sound is optional. A missing clip or unavailable device must never block play.
    sample=undefined
  }
}
