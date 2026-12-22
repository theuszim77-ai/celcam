# CelCam — Celular como webcam + Body Tracking + Estúdio 3D

Use o **celular como webcam** para o PC, com rastreamento corporal em tempo real
(100% local no navegador, via MediaPipe) e um **Estúdio 3D estilo Blender** que
grava o movimento e exporta para `.bvh`, script Blender `.py` e `.json`.

## Funcionalidades

- **Celular → PC**: WebRTC P2P com fallback automático para MJPEG; scanner
  de dispositivos com QR Code, pedido de permissão no celular, troca de
  câmera, resolução (480p/720p/1080p), lanterna, áudio e modo webcam limpo
  (`/webcam`) para OBS/Discord/Meet.
- **Tracking em tempo real** (modelos MediaPipe locais, sem nuvem):
  corpo 33 pontos (Full/Lite), mãos 21×2 com gestos, rosto 478 pontos com
  íris e expressões, detecção de objetos (EfficientDet) e detector de
  movimento. Esqueleto 2D com temas, juntas, rótulos e modo "só esqueleto".
- **Estúdio 3D**: manequim + armature em Three.js com ossos de comprimento
  fixo, smoothing One-Euro ajustável, dedos 3D opcionais, gravação/playback
  e exportação `.bvh` / Blender `.py` / `.json`.

## Rodar localmente

Requer Node ≥ 18 (e OpenSSL para gerar o certificado local).

```bash
npm install
npm start
```

- PC: <http://127.0.0.1:8080>
- Celular (mesma rede Wi-Fi): abra o QR Code em **Dispositivos** ou acesse
  `https://<IP-do-PC>:8443/celular` (na 1ª vez, aceite o certificado local em
  "Avançado → continuar").

## Deploy gratuito no Render

O `render.yaml` na raiz já define um Web Service **free**:

1. Faça fork/push deste repositório para o seu GitHub.
2. No Render: **New → Blueprint** (ou Web Service a partir do repo `celcam`).
3. Build: `npm install` · Start: `npm start` · Health check: `/api/health`.
4. Abra a URL `https://celcam.onrender.com`, aponte o celular para
   `.../celular`, clique em **Dispositivos → Solicitar câmera** no PC e
   permita no celular.

> Na nuvem o servidor usa a porta `PORT` da plataforma e o HTTPS é terminado
> pelo Render (`RENDER_EXTERNAL_URL`); localmente ele continua gerando o
> certificado autoassinado em `certs/` (pasta ignorada pelo Git).

## Limitações conhecidas

- Sem autenticação: foi feito para rede local confiável. Não exponha
  publicamente sem adicionar um token/pareamento.
- WebRTC usa STUN público (sem TURN). Na internet pública, quando o NAT não
  permite conexão direta, vale o fallback MJPEG (~20 fps). O tracking roda
  com inferências escalonadas (pose a cada frame; mãos/rosto/objetos em
  frames alternados) e modelo de pose **Lite** por padrão para reduzir a
  latência — dá para voltar ao Full no seletor de qualidade do painel.
- A janela `/webcam` é captura de janela (OBS), não uma câmera virtual de
  sistema (`v4l2loopback` é apenas detectado, não configurado).
- Gravações do Estúdio 3D ficam só em memória da aba, até exportar.

## Tecnologias

Node.js (HTTP/HTTPS/SSE) · MediaPipe Tasks Vision 1.5.0 (modelos locais) ·
Three.js 0.188.0 · WebRTC · MJPEG · One-Euro filter próprio.
