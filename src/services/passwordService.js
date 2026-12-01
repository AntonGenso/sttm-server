const bcrypt = require("bcryptjs");
const pool = require("../config/db");
const refreshTokenService = require("./refreshTokenService");

const SALT_ROUNDS = 10;

/**
 * Смена пароля — два пути с одним правилом: новый пароль закрывает все прежние
 * сессии. Иначе забытый вход на чужом компьютере (ради которого пароль обычно
 * и меняют) продолжал бы работать ещё 30 дней на refresh-токене.
 *
 * Правила сложности проверяет контроллер (`utils/password`) — сюда приходит уже
 * допустимый пароль.
 */

const httpError = (status, message) => {
  const error = new Error(message);
  error.status = status;
  return error;
};

const writePassword = async (userId, password, executor) => {
  const hash = await bcrypt.hash(password, SALT_ROUNDS);
  await executor.query("UPDATE users SET password = ? WHERE id = ?", [
    hash,
    userId,
  ]);
  await refreshTokenService.revokeAllForUser(userId, executor);
};

/**
 * Админ задаёт пароль чужому аккаунту — старый он не знает и знать не должен.
 * Все сессии владельца аккаунта закрываются.
 */
const resetPassword = async (userId, password) => {
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    await writePassword(userId, password, connection);
    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
};

/**
 * Пользователь меняет свой пароль, подтверждая текущий.
 *
 * Закрываются все сессии, включая ту, из которой пришёл запрос, — и для неё
 * тут же выдаётся новый refresh-токен: человек, сменивший пароль, остаётся в
 * панели, а все остальные его входы — нет. Возвращает этот токен.
 *
 * Неверный текущий пароль — 400, а не 401: 401 клиент понимает как «истёк
 * токен доступа» и пошёл бы его обновлять.
 */
const changeOwnPassword = async (userId, currentPassword, newPassword) => {
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();

    const [rows] = await connection.query(
      "SELECT password FROM users WHERE id = ? FOR UPDATE",
      [userId],
    );
    const user = rows[0];
    if (!user) {
      throw httpError(404, "User not found");
    }

    if (!(await bcrypt.compare(currentPassword, user.password))) {
      throw httpError(400, "Current password is incorrect");
    }
    if (await bcrypt.compare(newPassword, user.password)) {
      throw httpError(400, "New password must differ from the current one");
    }

    await writePassword(userId, newPassword, connection);
    const refreshToken = await refreshTokenService.issueRefreshToken(
      userId,
      connection,
    );

    await connection.commit();
    return refreshToken;
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
};

module.exports = {
  resetPassword,
  changeOwnPassword,
};
