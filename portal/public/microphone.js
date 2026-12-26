/* global AudioWorkletProcessor, registerProcessor */

// Runs beside the page, where the browser gives the sound of the microphone. It only hands it over.
class Microphone extends AudioWorkletProcessor {
  process(inputs) {
    const sound = inputs[0]?.[0];
    if (sound?.length) this.port.postMessage(sound.slice());
    return true;
  }
}

registerProcessor('nexus-microphone', Microphone);
