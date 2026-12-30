import { memo, useMemo, useState } from 'react';
import { Button } from '@mui/material';
import type { ThumbnailRule } from '../utils/media/thumbnailRuleUtils';
import { getThumbnailData } from '../utils/media/thumbnailRuleUtils';
import { loadEmbedMetadata } from '../utils/media/embedMetadata';
import type { VideoPageMetadata } from '../utils/media/pageMetadataUtils';
import WebsitePreview from './WebsitePreview';

interface Props {
  url: string;
  title: string;
  faviconUrl: string;
  rules: ThumbnailRule[];
  onOpen?: () => void;
  onDetails?: () => void;
  actionLabel?: string;
  imageOnly?: boolean;
}

const formatVideoDuration = (duration: number): string => {
  if (!Number.isFinite(duration) || duration < 0) return '';
  const totalSeconds = Math.floor(duration);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const twoDigits = (value: number) => value.toString().padStart(2, '0');

  return hours > 0
    ? `${twoDigits(hours)}:${twoDigits(minutes)}:${twoDigits(seconds)}`
    : `${twoDigits(minutes)}:${twoDigits(seconds)}`;
};

function describeVideo({ duration, width, height }: Pick<VideoPageMetadata, 'duration' | 'width' | 'height'>) {
  return [
    duration ? formatVideoDuration(duration) : '',
    width && height ? `${width} × ${height} (${height}p)` : '',
  ].filter(Boolean).join(' · ') || 'Sin datos de duración o calidad';
}

function Player({ source, title, direct }: { source: string; title: string; direct: boolean }) {
  const [status, setStatus] = useState<'initial' | 'loading' | 'ready' | 'permission' | 'error'>('initial');
  const [info, setInfo] = useState('');

  async function readMetadata(authorize = false) {
    setStatus('loading');
    try {
      const data = await loadEmbedMetadata(source, authorize);
      if (!data) {
        setStatus('permission');
        return;
      }
      setInfo(describeVideo(data));
      setStatus('ready');
    } catch (error) {
      setStatus('error');
      setInfo(error instanceof Error ? error.message : 'No se pudieron leer los metadatos.');
    }
  }

  return (
    <>
      <div className="media-frame player">
        {direct ? (
          <video src={source} controls preload="metadata" aria-label={title}
            onLoadedMetadata={({ currentTarget: video }) => {
              setInfo(describeVideo({ duration: video.duration, width: video.videoWidth, height: video.videoHeight }));
              setStatus('ready');
            }}
            onError={() => { setInfo('No se pudo cargar el video.'); setStatus('error'); }} />
        ) : (
          <iframe loading="lazy" src={source} title={title} onLoad={() => void readMetadata()}
            allowFullScreen allow="accelerometer; clipboard-write; encrypted-media; gyroscope; picture-in-picture" />
        )}
      </div>
      <div className="media-info">
        {status === 'loading' && 'Leyendo duración y calidad…'}
        {status === 'ready' && info}
        {status === 'error' && <span title={info} className="ellipsis">{info}</span>}
        {!direct && (status === 'permission' || status === 'error') &&
          <Button size="small" onClick={() => void readMetadata(true)}>
            {status === 'permission' ? 'Autorizar lectura de metadatos' : 'Reintentar'}
          </Button>}
      </div>
    </>
  );
}

function BookmarkMedia({ url, title, faviconUrl, rules, onOpen, onDetails, imageOnly, actionLabel }: Props) {
  const data = useMemo(() => getThumbnailData(url, rules), [url, rules]);
  const [failedImage, setFailedImage] = useState<string | null>(null);
  if (data.type === 'embed' && data.embedUrl && !imageOnly) {
    return <Player key={data.embedUrl} source={data.embedUrl} title={title} direct={!data.iframeAllowed} />;
  }
  if (data.type === 'image' && data.imageUrl && failedImage !== data.imageUrl) {
    const image = <img loading="lazy" src={data.imageUrl} alt={title} onError={() => setFailedImage(data.imageUrl)} />;
    return onDetails ? (
      <button className="media-frame rule-image" onClick={onDetails} aria-label={actionLabel ?? `Ver detalle de ${title}`}>
        {image}
      </button>
    ) : (
      <a className="media-frame rule-image" href={url} target="_blank" rel="noopener noreferrer" onClick={onOpen}>
        {image}
      </a>
    );
  }
  if (data.type === 'none' && !imageOnly) return null;
  return <WebsitePreview key={url} url={url} title={title} faviconUrl={faviconUrl}
    onOpen={onOpen} onDetails={onDetails} actionLabel={actionLabel} />;
}

export default memo(BookmarkMedia);
