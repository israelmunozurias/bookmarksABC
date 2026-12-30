import React, { useMemo, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControl,
  Grid,
  IconButton,
  InputAdornment,
  InputLabel,
  MenuItem,
  Paper,
  Select,
  TextField,
  Tooltip,
  Typography,
} from '@mui/material';
import Add from '@mui/icons-material/Add';
import Close from '@mui/icons-material/Close';
import Delete from '@mui/icons-material/Delete';
import Edit from '@mui/icons-material/Edit';
import Search from '@mui/icons-material/Search';
import { DEFAULT_THUMBNAIL_RULES, validateThumbnailRule } from '../utils/media/thumbnailRuleUtils';
import type { ThumbnailRule } from '../utils/media/thumbnailRuleUtils';

interface ThumbnailRulesViewProps {
  rules: ThumbnailRule[];
  onSaveRules: (rules: ThumbnailRule[]) => Promise<void>;
  storageError: string | null;
}

interface RuleForm {
  name: string;
  domain: string;
  type: ThumbnailRule['type'];
  template: string;
  idPattern: string;
}

const emptyForm: RuleForm = {
  name: '',
  domain: '',
  type: 'embed',
  template: '',
  idPattern: '',
};

const ThumbnailRulesView: React.FC<ThumbnailRulesViewProps> = ({
  rules,
  onSaveRules,
  storageError,
}) => {
  const [query, setQuery] = useState('');
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<RuleForm>(emptyForm);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [restoreConfirmOpen, setRestoreConfirmOpen] = useState(false);

  const visibleRules = useMemo(() => {
    const normalizedQuery = query.trim().toLocaleLowerCase();
    return rules
      .filter((rule) =>
        [rule.name, rule.domain, rule.template, rule.type, rule.idPattern ?? '']
          .some((value) => value.toLocaleLowerCase().includes(normalizedQuery)),
      )
      .sort((a, b) => a.domain.localeCompare(b.domain, 'es'));
  }, [query, rules]);

  const openNewRule = () => {
    setEditingId(null);
    setForm(emptyForm);
    setErrorMessage(null);
    setDialogOpen(true);
  };

  const openEditRule = (rule: ThumbnailRule) => {
    setEditingId(rule.id);
    setForm({
      name: rule.name,
      domain: rule.domain,
      type: rule.type,
      template: rule.template,
      idPattern: rule.idPattern ?? '',
    });
    setErrorMessage(null);
    setDialogOpen(true);
  };

  const closeDialog = () => {
    if (saving) return;
    setDialogOpen(false);
    setErrorMessage(null);
  };

  const handleSave = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const domain = form.domain.trim().toLowerCase().replace(/^www\./, '');
    const updatedRule: ThumbnailRule = {
      id: editingId ?? crypto.randomUUID(),
      ...form,
      name: form.name.trim(),
      domain,
      template: form.template.trim(),
      idPattern: form.idPattern.trim() || undefined,
    };
    const validationError = validateThumbnailRule(updatedRule);
    if (validationError) {
      setErrorMessage(validationError);
      return;
    }

    const duplicateDomain = rules.some(
      (rule) => rule.id !== editingId && rule.domain.toLowerCase() === domain,
    );
    if (duplicateDomain) {
      setErrorMessage('Ya existe una regla para ese dominio. Edita la regla existente.');
      return;
    }

    const updatedRules = editingId
      ? rules.map((rule) => rule.id === editingId ? updatedRule : rule)
      : [...rules, updatedRule];
    setSaving(true);
    try {
      await onSaveRules(updatedRules);
      setDialogOpen(false);
      setErrorMessage(null);
    } catch (saveError) {
      setErrorMessage(saveError instanceof Error ? saveError.message : 'No se pudo guardar la regla.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (ruleId: string) => {
    setSaving(true);
    setErrorMessage(null);
    try {
      await onSaveRules(rules.filter((rule) => rule.id !== ruleId));
    } catch (saveError) {
      setErrorMessage(saveError instanceof Error ? saveError.message : 'No se pudo eliminar la regla.');
    } finally {
      setSaving(false);
    }
  };

  const handleRestoreDefaults = async () => {
    setSaving(true);
    setErrorMessage(null);
    try {
      await onSaveRules(DEFAULT_THUMBNAIL_RULES.map((rule) => ({ ...rule })));
      setRestoreConfirmOpen(false);
    } catch (saveError) {
      setErrorMessage(saveError instanceof Error ? saveError.message : 'No se pudieron restaurar las reglas.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Box>
      <Box sx={{ mb: 2.5, display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', gap: 2 }}>
        <Box>
          <Typography variant="overline" sx={{ color: 'primary.main', fontWeight: 800, letterSpacing: '0.12em' }}>
            Configuración
          </Typography>
          <Typography variant="h4" sx={{ fontWeight: 800, letterSpacing: '-0.04em', lineHeight: 1.1 }}>
            ABC de miniaturas
          </Typography>
          <Typography variant="body2" color="text.secondary" sx={{ mt: 0.8 }}>
            Agrega o edita reglas por dominio. Los cambios se guardan en esta extensión.
          </Typography>
        </Box>
        <Button variant="contained" startIcon={<Add />} onClick={openNewRule} disabled={saving}>
          Nueva regla
        </Button>
      </Box>

      {storageError && <Alert severity="error" sx={{ mb: 2 }}>{storageError}</Alert>}
      {errorMessage && !dialogOpen && <Alert severity="error" sx={{ mb: 2 }}>{errorMessage}</Alert>}

      <Paper
        sx={{
          p: 1.5,
          mb: 2,
          borderRadius: 3,
          border: '1px solid #e8e8ef',
          boxShadow: '0 6px 24px rgba(24,24,27,0.04)',
        }}
      >
        <TextField
          fullWidth
          size="small"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Buscar por nombre, dominio o plantilla..."
          InputProps={{
            startAdornment: (
              <InputAdornment position="start">
                <Search />
              </InputAdornment>
            ),
          }}
          sx={{ '& .MuiOutlinedInput-root': { borderRadius: 2.5, backgroundColor: '#fafafa' } }}
        />
      </Paper>

      <Grid container spacing={1.5}>
        {visibleRules.map((rule) => (
          <Grid item xs={12} md={6} key={rule.id}>
            <Card sx={{ height: '100%', borderRadius: 3 }}>
              <CardContent sx={{ p: 2.25 }}>
                <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 1, mb: 1.25 }}>
                  <Box sx={{ minWidth: 0 }}>
                    <Typography variant="h6" sx={{ fontSize: '1.05rem', fontWeight: 750 }}>
                      {rule.name}
                    </Typography>
                    <Typography variant="body2" color="text.secondary">
                      {rule.domain} y sus subdominios
                    </Typography>
                  </Box>
                  <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
                    <Chip size="small" label={rule.type === 'image' ? 'Imagen' : 'Embed'} color={rule.type === 'image' ? 'secondary' : 'primary'} variant="outlined" />
                    <Tooltip title="Editar regla">
                      <IconButton size="small" onClick={() => openEditRule(rule)} disabled={saving}>
                        <Edit fontSize="small" />
                      </IconButton>
                    </Tooltip>
                    <Tooltip title="Eliminar regla">
                      <IconButton size="small" color="error" onClick={() => void handleDelete(rule.id)} disabled={saving}>
                        <Delete fontSize="small" />
                      </IconButton>
                    </Tooltip>
                  </Box>
                </Box>
                <Typography variant="caption" sx={{ fontWeight: 700, display: 'block', mb: 0.5 }}>
                  Plantilla de destino
                </Typography>
                <Typography
                  variant="body2"
                  sx={{
                    p: 1,
                    borderRadius: 1.5,
                    backgroundColor: '#f6f7fb',
                    color: 'text.secondary',
                    overflowWrap: 'anywhere',
                    fontFamily: 'monospace',
                  }}
                >
                  {rule.template}
                </Typography>
                {rule.idPattern && (
                  <>
                    <Typography variant="caption" sx={{ fontWeight: 700, display: 'block', mt: 1.25, mb: 0.5 }}>
                      Patrón de extracción del ID
                    </Typography>
                    <Typography
                      variant="body2"
                      sx={{
                        p: 1,
                        borderRadius: 1.5,
                        backgroundColor: '#f6f7fb',
                        color: 'text.secondary',
                        overflowWrap: 'anywhere',
                        fontFamily: 'monospace',
                      }}
                    >
                      {rule.idPattern}
                    </Typography>
                  </>
                )}
              </CardContent>
            </Card>
          </Grid>
        ))}
        {visibleRules.length === 0 && (
          <Grid item xs={12}>
            <Paper sx={{ p: 4, textAlign: 'center', borderRadius: 3, border: '1px solid #e8e8ef' }}>
              <Typography color="text.secondary">
                {rules.length ? 'No hay reglas que coincidan con la búsqueda.' : 'Todavía no hay reglas. Agrega la primera.'}
              </Typography>
            </Paper>
          </Grid>
        )}
      </Grid>

      <Paper sx={{ mt: 2, p: 2, borderRadius: 3, border: '1px solid #e8e8ef' }}>
        <Typography variant="subtitle2" sx={{ fontWeight: 750, mb: 0.5 }}>
          Cómo se aplican las reglas
        </Typography>
        <Typography variant="body2" color="text.secondary">
          Las reglas por dominio tienen prioridad. Para favoritos sin regla se intenta mostrar la imagen Open Graph de la página, sin cargarla en un iframe. Al permitir el acceso desde una vista previa, se habilita para todos los sitios en una sola autorización.
        </Typography>
        <Button size="small" sx={{ mt: 1 }} onClick={() => setRestoreConfirmOpen(true)} disabled={saving}>
          Restaurar reglas iniciales
        </Button>
      </Paper>

      <Dialog
        open={restoreConfirmOpen}
        onClose={() => !saving && setRestoreConfirmOpen(false)}
      >
        <DialogTitle>¿Restaurar reglas iniciales?</DialogTitle>
        <DialogContent>
          <Typography variant="body2" color="text.secondary">
            Esto reemplaza todas tus reglas actuales por las reglas incluidas originalmente.
          </Typography>
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2 }}>
          <Button onClick={() => setRestoreConfirmOpen(false)} disabled={saving}>Cancelar</Button>
          <Button
            variant="contained"
            color="error"
            onClick={() => void handleRestoreDefaults()}
            disabled={saving}
          >
            Restaurar
          </Button>
        </DialogActions>
      </Dialog>

      <Dialog open={dialogOpen} onClose={closeDialog} maxWidth="sm" fullWidth>
        <Box component="form" onSubmit={(event: React.FormEvent<HTMLFormElement>) => void handleSave(event)}>
          <DialogTitle sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            {editingId ? 'Editar regla' : 'Nueva regla'}
            <IconButton aria-label="Cerrar" onClick={closeDialog} disabled={saving}>
              <Close />
            </IconButton>
          </DialogTitle>
          <DialogContent sx={{ display: 'flex', flexDirection: 'column', gap: 2, pt: '12px !important' }}>
            {errorMessage && <Alert severity="error">{errorMessage}</Alert>}
            <TextField
              label="Nombre"
              value={form.name}
              onChange={(event) => setForm({ ...form, name: event.target.value })}
              required
              autoFocus
            />
            <TextField
              label="Dominio"
              placeholder="example.com"
              helperText="Coincide con el dominio y todos sus subdominios."
              value={form.domain}
              onChange={(event) => setForm({ ...form, domain: event.target.value })}
              required
            />
            <FormControl>
              <InputLabel id="thumbnail-rule-type-label">Tipo de resultado</InputLabel>
              <Select
                labelId="thumbnail-rule-type-label"
                label="Tipo de resultado"
                value={form.type}
                onChange={(event) => setForm({ ...form, type: event.target.value as ThumbnailRule['type'] })}
              >
                <MenuItem value="embed">Embed</MenuItem>
                <MenuItem value="image">Imagen</MenuItem>
              </Select>
            </FormControl>
            <TextField
              label="URL de destino"
              placeholder="https://ejemplo.com/embed/{id}"
              value={form.template}
              onChange={(event) => setForm({ ...form, template: event.target.value })}
              helperText="Variables: {id}, {id_underscore}, {viewkey}, {video_id}, {v}, {path}, {url}, {origin}. {url} sola reutiliza la URL original."
              required
            />
            <TextField
              label="Patrón para extraer {id} de la ruta (opcional)"
              placeholder="/es/([a-zA-Z0-9]{11})"
              value={form.idPattern}
              onChange={(event) => setForm({ ...form, idPattern: event.target.value })}
              helperText="Expresión aplicada a la ruta. El primer grupo entre paréntesis será el ID."
            />
          </DialogContent>
          <DialogActions sx={{ px: 3, pb: 2 }}>
            <Button onClick={closeDialog} disabled={saving}>Cancelar</Button>
            <Button type="submit" variant="contained" disabled={saving}>
              {saving ? 'Guardando...' : 'Guardar regla'}
            </Button>
          </DialogActions>
        </Box>
      </Dialog>
    </Box>
  );
};

export default ThumbnailRulesView;
