import { fileStoreIsSetUp, uploadLink } from "@/lib/file-store/store";
import { deviceEntrance } from "@/modules/devices/entrance";

const type = "image/webp";
type Place = { screen: number; path: string; bytes: number };

/** Fresh screenshots during a live view: which ones have arrived, and where to put the next (docs/device-messages.md). */
export const POST = deviceEntrance({
  runs: "device_live_pictures",
  needsKey: true,
  isReady: fileStoreIsSetUp,
  values: (message) => ({
    session: message.id,
    account: message.account,
    sent: message.sent,
    pictures: message.pictures,
  }),
  reply: ({ go_on, places }) => ({
    goOn: go_on,
    ...(places !== undefined && {
      type,
      places: (places as Place[]).map(({ screen, path, bytes }) => ({
        screen,
        picture: uploadLink(path, type, bytes),
      })),
    }),
  }),
});
