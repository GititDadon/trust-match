#!/usr/bin/env bash
# Builds every showcase deliverable from the captures: full film, WhatsApp edit, teaser and cover.
set -euo pipefail
cd "$(dirname "$0")/../.."
OUT=showcase/out; mkdir -p "$OUT"
python3 showcase/music/compose.py full   "$OUT/music-full.wav"
python3 showcase/music/compose.py teaser "$OUT/music-teaser.wav"
node showcase/render/render.cjs --cut full   --out "$OUT/full-video.mp4"
node showcase/render/render.cjs --cut teaser --out "$OUT/teaser-video.mp4"
node showcase/render/render.cjs --cut cover  --png "$OUT/Trust-Match-Cover.png"
mux() { ffmpeg -y -loglevel error -i "$1" -i "$2" -map 0:v -map 1:a -c:v copy -c:a aac -b:a 256k -ar 48000 -shortest -movflags +faststart "$3"; }
mux "$OUT/full-video.mp4"   "$OUT/music-full.wav"   "$OUT/Trust-Match-Showcase.mp4"
mux "$OUT/teaser-video.mp4" "$OUT/music-teaser.wav" "$OUT/Trust-Match-Teaser.mp4"
# WhatsApp: 720p, H.264 Main, AAC, faststart, two-pass to stay under 16 MB
D=$(ffprobe -v error -show_entries format=duration -of csv=p=0 "$OUT/Trust-Match-Showcase.mp4")
VB=$(python3 -c "print(int((14.0*8*1024*1024/$D - 128000)/1000))")
for p in 1 2; do
  ffmpeg -y -loglevel error -i "$OUT/Trust-Match-Showcase.mp4" -vf "scale=1280:720:flags=lanczos" -c:v libx264 -profile:v main -preset slow -b:v ${VB}k -maxrate $((VB*2))k -bufsize $((VB*2))k -pass $p -passlogfile "$OUT/x264" -pix_fmt yuv420p \
    $( [ $p = 1 ] && echo "-an -f mp4 /dev/null" || echo "-c:a aac -b:a 128k -ar 44100 -movflags +faststart $OUT/Trust-Match-WhatsApp.mp4" )
done
rm -f "$OUT"/x264*
ls -la "$OUT"/Trust-Match-*
