import React from 'react';
import {
  Card,
  CardContent,
  Box,
  Typography,
  useTheme,
  alpha,
} from '@mui/material';
import Folder from '@mui/icons-material/Folder';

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
        minHeight: 150,
        borderRadius: 3,
        transition: 'all 180ms ease',
        border: '1px solid #e8e8ef',
        background:
          'linear-gradient(145deg, rgba(91,91,214,0.08), rgba(255,255,255,1) 65%)',
        '&:hover': {
          transform: 'translateY(-3px)',
          borderColor: alpha(theme.palette.primary.main, 0.35),
          boxShadow: `0 12px 28px ${alpha(theme.palette.primary.main, 0.12)}`,
        },
      }}
    >
      <CardContent sx={{ textAlign: 'center', py: 3 }}>
        <Box
          sx={{
            mb: 1.5,
            mx: 'auto',
            width: 64,
            height: 64,
            borderRadius: '18px',
            display: 'grid',
            placeItems: 'center',
            backgroundColor: alpha(theme.palette.primary.main, 0.1),
          }}
        >
          <Folder
            sx={{
              fontSize: 38,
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

export default React.memo(FolderCard);
