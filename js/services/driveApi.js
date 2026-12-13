const DRIVE_FILES_URL = 'https://www.googleapis.com/drive/v3/files';
const DRIVE_UPLOAD_URL = 'https://www.googleapis.com/upload/drive/v3/files';
const FILE_FIELDS = 'id,name,modifiedTime';

export class DriveApiError extends Error {
  constructor(message, { status = 0, code = 'drive' } = {}) {
    super(message);
    this.name = 'DriveApiError';
    this.status = status;
    this.code = code;
  }
}

export function isAuthError(error) {
  return error instanceof DriveApiError && (error.status === 401 || error.code === 'auth');
}

export function isNetworkError(error) {
  return error instanceof DriveApiError && error.code === 'network';
}

function authHeaders(token, extra = {}) {
  return {
    Authorization: `Bearer ${token}`,
    ...extra,
  };
}

function messageForStatus(status) {
  if (status === 401) {
    return 'Сессия Google истекла. Войдите снова.';
  }
  if (status === 403) {
    return 'Google Диск отклонил запрос. Проверьте, что Drive API включён и приложению выданы права.';
  }
  if (status === 404) {
    return 'Файл не найден на Google Диске.';
  }
  if (status === 429) {
    return 'Слишком много запросов к Google Диску. Попробуйте позже.';
  }
  return `Ошибка Google Диска (${status}).`;
}

async function request(url, options = {}) {
  let response;

  try {
    response = await fetch(url, options);
  } catch {
    throw new DriveApiError(
      'Нет подключения к интернету. Данные сохранены локально.',
      { code: 'network' },
    );
  }

  if (!response.ok) {
    let detail = '';
    try {
      const body = await response.text();
      if (body) {
        try {
          const parsed = JSON.parse(body);
          detail = parsed?.error?.message ?? '';
        } catch {
          detail = '';
        }
      }
    } catch {
      /* Тело ошибки необязательно. */
    }

    const message = messageForStatus(response.status);
    throw new DriveApiError(
      detail && response.status !== 401 ? `${message} ${detail}` : message,
      {
        status: response.status,
        code: response.status === 401 ? 'auth' : 'drive',
      },
    );
  }

  return response;
}

function multipartBody(metadata, content) {
  const boundary = `apbudget-${Date.now().toString(36)}-${Math.random().toString(16).slice(2)}`;
  const body = [
    `--${boundary}`,
    'Content-Type: application/json; charset=UTF-8',
    '',
    JSON.stringify(metadata),
    `--${boundary}`,
    'Content-Type: application/json; charset=UTF-8',
    '',
    JSON.stringify(content, null, 2),
    `--${boundary}--`,
    '',
  ].join('\r\n');

  return {
    body,
    contentType: `multipart/related; boundary=${boundary}`,
  };
}

export async function findFile(token, name) {
  const params = new URLSearchParams({
    q: `name = '${String(name).replace(/'/g, "\\'")}' and trashed = false`,
    fields: 'files(id,name,modifiedTime)',
    pageSize: '10',
    spaces: 'drive',
  });

  const response = await request(`${DRIVE_FILES_URL}?${params.toString()}`, {
    headers: authHeaders(token),
  });
  const data = await response.json();
  const files = Array.isArray(data?.files) ? data.files : [];

  files.sort((left, right) => (
    Date.parse(right.modifiedTime ?? '') - Date.parse(left.modifiedTime ?? '')
  ));

  return files[0] ?? null;
}

export async function createJsonFile(token, name, content) {
  const { body, contentType } = multipartBody(
    { name, mimeType: 'application/json' },
    content,
  );
  const params = new URLSearchParams({
    uploadType: 'multipart',
    fields: FILE_FIELDS,
  });

  const response = await request(`${DRIVE_UPLOAD_URL}?${params.toString()}`, {
    method: 'POST',
    headers: authHeaders(token, { 'Content-Type': contentType }),
    body,
  });

  return response.json();
}

export async function updateJsonFile(token, fileId, content) {
  const { body, contentType } = multipartBody(
    { mimeType: 'application/json' },
    content,
  );
  const params = new URLSearchParams({
    uploadType: 'multipart',
    fields: FILE_FIELDS,
  });

  const response = await request(
    `${DRIVE_UPLOAD_URL}/${encodeURIComponent(fileId)}?${params.toString()}`,
    {
      method: 'PATCH',
      headers: authHeaders(token, { 'Content-Type': contentType }),
      body,
    },
  );

  return response.json();
}

export async function downloadJsonFile(token, fileId) {
  const response = await request(
    `${DRIVE_FILES_URL}/${encodeURIComponent(fileId)}?alt=media`,
    { headers: authHeaders(token) },
  );

  const text = await response.text();

  try {
    return JSON.parse(text);
  } catch {
    throw new DriveApiError(
      'Файл на Google Диске повреждён: не удалось прочитать JSON.',
      { code: 'invalid' },
    );
  }
}
