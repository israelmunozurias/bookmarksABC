import { useState } from 'react';
import { Box, Button, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle, Typography } from '@mui/material';
import Language from '@mui/icons-material/Language';
import { useAppSelector } from '../store/hooks';
import { getBaseDomain } from '../utils/bookmarkUtils';
import { checkDomainAvailability, runWithConcurrency } from '../utils/urlAvailability';

interface DomainCheckResult {
  domain: string;
  url: string;
}

interface Props {
  disabled: boolean;
  checking: boolean;
  onChecking: (checking: boolean) => void;
  onError: (message: string | null) => void;
}

export function DomainCheck({ disabled, checking, onChecking, onError }: Props) {
  const bookmarks = useAppSelector(state => state.bookmarks.bookmarks);
  const [domainCheckProgress, setDomainCheckProgress] = useState({ completed: 0, total: 0 });
  const [showDomainCheckResults, setShowDomainCheckResults] = useState(false);
  const [inactiveDomains, setInactiveDomains] = useState<DomainCheckResult[]>([]);
  const [unverifiedDomains, setUnverifiedDomains] = useState<DomainCheckResult[]>([]);

  const handleCheckDomains = async () => {
    onChecking(true);
    setShowDomainCheckResults(false);
    setInactiveDomains([]);
    setUnverifiedDomains([]);
    onError(null);

    const uniqueDomains = new Map<string, DomainCheckResult>();
    const originsSeen = new Set<string>();
    for (const { httpOrigin } of bookmarks) {
      if (!httpOrigin || originsSeen.has(httpOrigin)) continue;
      originsSeen.add(httpOrigin);
      const domain = getBaseDomain(httpOrigin);
      if (!domain) continue;
      const protocol = httpOrigin.startsWith('https:') ? 'https:' : 'http:';
      if (!uniqueDomains.has(domain) || protocol === 'https:') {
        uniqueDomains.set(domain, { domain, url: `${protocol}//${domain}/` });
      }
    }

    const domains = Array.from(uniqueDomains.values());
    setDomainCheckProgress({ completed: 0, total: domains.length });

    try {
      if (domains.length > 0) {
        if (typeof chrome === 'undefined' || !chrome.permissions?.request) {
          throw new Error('Abre el gestor desde la extensión instalada en Chrome.');
        }

        const origins = domains.map(({ url }) => `${url}*`);
        const granted = await chrome.permissions.request({ origins });
        if (!granted) {
          throw new Error('No se concedieron permisos para comprobar los dominios.');
        }
      }

      let completed = 0;
      let lastUpdate = 0;
      const inactive: DomainCheckResult[] = [];
      const unverified: DomainCheckResult[] = [];
      await runWithConcurrency(domains, 12, async (domain) => {
        const availability = await checkDomainAvailability(domain.url);
        if (availability === 'unavailable') inactive.push(domain);
        if (availability === 'unknown') unverified.push(domain);
        completed += 1;
        if (completed === domains.length || performance.now() - lastUpdate >= 150) {
          lastUpdate = performance.now();
          setDomainCheckProgress({ completed, total: domains.length });
        }
      });
      setInactiveDomains(inactive);
      setUnverifiedDomains(unverified);
      setShowDomainCheckResults(true);
    } catch (checkError) {
      onError(
        checkError instanceof Error
          ? checkError.message
          : 'No se pudieron comprobar los dominios.',
      );
    } finally {
      onChecking(false);
    }
  };


  return (
    <>
      <Button
        className="tool-button"
        disabled={disabled || checking}
        startIcon={checking ? <CircularProgress size={16} /> : <Language />}
        onClick={handleCheckDomains}
        title="Comprobar los dominios base de todos los favoritos"
      >
        {checking
          ? `Dominios ${domainCheckProgress.completed}/${domainCheckProgress.total}`
          : 'Comprobar dominios'}
      </Button>
      <Dialog
        open={showDomainCheckResults}
        onClose={() => setShowDomainCheckResults(false)}
        maxWidth="xs"
        fullWidth
        aria-labelledby="domain-check-results-title"
      >
        <DialogTitle id="domain-check-results-title">Dominios base caídos</DialogTitle>
        <DialogContent dividers>
          {domainCheckProgress.total === 0 ? (
            <Typography>No hay dominios para comprobar.</Typography>
          ) : inactiveDomains.length > 0 ? (
            <>
              <Typography variant="body2" sx={{ mb: 1 }}>
                Estos dominios devolvieron un error.
              </Typography>
              <Box component="ul" sx={{ m: 0, pl: 2.5 }}>
                {inactiveDomains.map(({ domain, url }) => (
                  <Box component="li" key={domain}>
                    <Typography
                      component="a"
                      href={url}
                      target="_blank"
                      rel="noopener noreferrer"
                      sx={{ color: 'primary.main', textDecoration: 'underline' }}
                    >
                      {domain}
                    </Typography>
                  </Box>
                ))}
              </Box>
            </>
          ) : unverifiedDomains.length > 0 ? (
            <Typography>
              No se pudo confirmar que haya dominios caídos. {unverifiedDomains.length} dominio(s)
              no permitieron verificar su estado.
            </Typography>
          ) : (
            <Typography>No se encontraron dominios caídos.</Typography>
          )}
          {inactiveDomains.length > 0 && unverifiedDomains.length > 0 && (
            <Typography variant="body2" sx={{ mt: 1 }}>
              No se pudo verificar el estado de {unverifiedDomains.length} dominio(s).
            </Typography>
          )}
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setShowDomainCheckResults(false)}>Cerrar</Button>
        </DialogActions>
      </Dialog>


    </>
  );
}
