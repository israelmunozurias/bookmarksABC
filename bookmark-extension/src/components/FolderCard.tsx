import React from 'react';
import {
  Card,
  CardContent,
  Box,
  Typography,
  useTheme,
  alpha,
} from '@mui/material';
import {
  Folder,
} from '@mui/icons-material';

interface FolderCardProps {
  folderId: string;
  folderName: string;
  onNavigate: (folderId: string) => void;
}

const FolderCard: React.FC<FolderCardProps> = ({ folderId, folderName, onNavigate }) => {
  const theme = useTheme();

  return (
    <Card
      onClick={() => onNavigate(folderId)}
      sx={{
        cursor: 'pointer',
        transition: 'all 0.2s ease',
        '&:hover': {
          transform: 'translateY(-4px)',
          boxShadow: `0 4px 20px ${alpha(theme.palette.primary.main, 0.3)}`,
        },
        border: `2px solid ${alpha(theme.palette.primary.main, 0.2)}`,
      }}
    >
      <CardContent sx={{ textAlign: 'center', py: 3 }}>
        <Box sx={{ mb: 2 }}>
          <Folder
            sx={{
              fontSize: 60,
              color: theme.palette.primary.main,
            }}
          />
        </Box>
        <Typography
          variant="subtitle1"
          sx={{
            fontWeight: 600,
            color: theme.palette.text.primary,
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
            px: 1,
          }}
          title={folderName}
        >
          {folderName}
        </Typography>
        <Typography
          variant="caption"
          color="text.secondary"
          sx={{ mt: 0.5, display: 'block' }}
        >
          Clic para abrir
        </Typography>
      </CardContent>
    </Card>
  );
};

export default FolderCard;