# Bera Songs — by Bera Tech
Multi-purpose music/video web: image song-list OCR + Download All, music search/charts/suggestions/lyrics, video search with MP4 quality, Audiomack, TikTok/IG/FB link download, Shazam identify, transcribe, vocal split, synced lyrics. Powered by Casper APIs (free, no key). Plain Node, zero dependencies, low RAM.

## Run locally
    node server.js        # http://localhost:8095  (PORT env to change)

## VPS deploy (light, beside bots)
    cd ~/bera-songs && pm2 start ecosystem.config.cjs && pm2 save
Check RAM first (free -h); app capped 150M in pm2 config. Use a free port (8095 default; bots use 8090-8092).

## Domain (nginx)
Point domain DNS A record to VPS IP, then nginx server block proxying to 127.0.0.1:8095, then certbot for HTTPS. Do not disturb existing bot/nginx blocks — add a new server block only.
