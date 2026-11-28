#!/bin/sh
# Rebuilds the home-screen icons from icons/icon.svg (needs ImageMagick 7 with librsvg).
# "any" icons use the art at full size; the maskable one shrinks it into Android's safe zone.
set -e
cd "$(dirname "$0")/../icons"
render() {  # scale size out
  sed "s/var-scale/$1/" icon.svg > .tmp-icon.svg
  magick -background none -density 384 .tmp-icon.svg -resize "$2x$2" -strip "PNG32:$3"
}
render 1 192 icon-192.png
render 1 512 icon-512.png
render 0.78 512 icon-maskable-512.png
render 1 180 apple-touch-icon.png
rm .tmp-icon.svg
