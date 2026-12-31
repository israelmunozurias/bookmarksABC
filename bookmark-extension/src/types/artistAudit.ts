export const artistAuditCommand = 'artists/audit';
export const artistAuditKey = 'artist_audit_status';

export interface ArtistAuditStatus {
  checkedAt: number;
  error?: string;
}
