export type PlaybackSnapshot = {
  videoId: string;
  status: "playing" | "paused" | "buffering" | "unavailable";
  position: number;
};

export type RoomModes = {
  allowed: boolean;
  hostOnline: boolean;
  playback: PlaybackSnapshot | null;
};
