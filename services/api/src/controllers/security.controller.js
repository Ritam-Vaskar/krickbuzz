import { env } from '../config/env.js'

export function getCsrfToken(req, res) {
  res.status(200).json({
    data: {
      csrfToken: res.locals.csrfToken,
      headerName: env.cookies.csrfHeaderName,
    },
  })
}
