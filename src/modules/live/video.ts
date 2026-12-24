import type { RelayServer } from "@/lib/relay";

/** How long the browser looks for ways to the device before it sends what it found. */
const GATHER_FOR = 2500;
/** How long the device may take to answer. Without its wake-up call it hears of a view at its next check-in. */
const ANSWER_WITHIN = 75_000;
/** How long the video may take after that. */
const CONNECT_WITHIN = 12_000;

/** The browser's end of a live view. Video comes in, and nothing goes out. */
export function openVideo(
  servers: RelayServer[],
  sound: boolean,
  on: { shows: (stream: MediaStream) => void; fails: () => void },
) {
  const connection = new RTCPeerConnection({ iceServers: servers });
  const stream = new MediaStream();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let waitsFor = 0;
  const failAfter = (time: number) => {
    clearTimeout(timer);
    // A connection that works goes on while it is being renewed.
    if (connection.connectionState !== "connected") timer = setTimeout(on.fails, time);
  };
  connection.addTransceiver("video", { direction: "recvonly" });
  if (sound) connection.addTransceiver("audio", { direction: "recvonly" });
  connection.ontrack = ({ track }) => stream.addTrack(track);
  connection.onconnectionstatechange = () => {
    if (connection.connectionState === "connected") {
      clearTimeout(timer);
      on.shows(stream);
    } else if (connection.connectionState === "failed") on.fails();
  };

  /** Asked before the search begins: a second search says "complete" of the first one until it has begun. */
  const gathered = () =>
    new Promise<void>((done) => {
      setTimeout(done, GATHER_FOR);
      connection.addEventListener("icecandidate", ({ candidate }) => {
        if (candidate === null) done();
      });
    });

  return {
    /** What the device has to answer. With new servers it finds its way again. */
    async offer(renewed?: RelayServer[]) {
      waitsFor = 0;
      if (renewed) connection.setConfiguration({ iceServers: renewed });
      const offer = await connection.createOffer({ iceRestart: Boolean(renewed) });
      const allFound = gathered();
      await connection.setLocalDescription(offer);
      await allFound;
      return connection.localDescription!.sdp;
    },
    /** The number that the site gave the offer. The device's answer carries it too. */
    sent(number: number) {
      waitsFor = number;
      failAfter(ANSWER_WITHIN);
    },
    async take(answer: string, number: number) {
      if (number !== waitsFor) return;
      waitsFor = 0;
      failAfter(CONNECT_WITHIN);
      await connection.setRemoteDescription({ type: "answer", sdp: answer }).catch(on.fails);
    },
    close() {
      clearTimeout(timer);
      connection.onconnectionstatechange = null;
      connection.close();
    },
  };
}
export type Video = ReturnType<typeof openVideo>;
