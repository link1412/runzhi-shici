#!/bin/zsh
# 渲染成片: 帧经管道直接进编码器(不落盘)。 用法: tools/film.sh <WxH> <ss> <out.mp4> [crf]
set -e
set -o pipefail
cd ${0:A:h:h}
SIZE=${1:-1920x1080}; SS=${2:-2}; OUT=${3:-out/shiliuziling_1080p.mp4}; CRF=${4:-17}
./build/render --root . --size $SIZE --ss $SS --fps 30 --from -4 --to 36.8 \
 | ffmpeg -y -v warning -f rawvideo -pix_fmt rgba -s $SIZE -r 30 -i - -i out/mix.wav -map 0:v -map 1:a \
   -vf "scale=out_color_matrix=bt709:out_range=tv,format=yuv420p" -color_primaries bt709 -color_trc bt709 -colorspace bt709 -color_range tv \
   -c:v libx264 -preset slow -crf $CRF -bsf:v h264_metadata=colour_primaries=1:transfer_characteristics=1:matrix_coefficients=1:video_full_range_flag=0 \
   -c:a aac -b:a 320k -movflags +faststart $OUT
