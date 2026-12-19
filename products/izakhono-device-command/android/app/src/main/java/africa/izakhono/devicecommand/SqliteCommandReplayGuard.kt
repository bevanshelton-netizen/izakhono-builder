package africa.izakhono.devicecommand

import android.content.Context
import android.database.sqlite.SQLiteDatabase
import android.database.sqlite.SQLiteOpenHelper
import android.database.sqlite.SQLiteConstraintException

/**
 * Durable local replay ledger. Unique constraints make command ID and nonce
 * consumption atomic across process restarts. This is not a cloud queue.
 */
class SqliteCommandReplayGuard(context: Context) : SQLiteOpenHelper(
    context.applicationContext,
    "izakhono_device_command_security.db",
    null,
    1
), CommandReplayGuard {

    override fun onCreate(db: SQLiteDatabase) {
        db.execSQL(
            "CREATE TABLE consumed_commands (" +
                "command_id TEXT PRIMARY KEY NOT NULL," +
                "nonce TEXT NOT NULL UNIQUE," +
                "expires_at INTEGER NOT NULL)"
        )
        db.execSQL("CREATE INDEX idx_consumed_commands_expiry ON consumed_commands(expires_at)")
    }

    override fun onUpgrade(db: SQLiteDatabase, oldVersion: Int, newVersion: Int) {
        // Security records are never silently discarded during an upgrade.
        throw IllegalStateException("Explicit replay-ledger migration required.")
    }

    @Synchronized
    override fun consume(commandId: String, nonce: String, expiresAtMillis: Long): Boolean {
        val db = writableDatabase
        db.beginTransaction()
        return try {
            db.delete("consumed_commands", "expires_at <= ?", arrayOf(System.currentTimeMillis().toString()))
            db.execSQL(
                "INSERT INTO consumed_commands(command_id, nonce, expires_at) VALUES(?, ?, ?)",
                arrayOf(commandId, nonce, expiresAtMillis)
            )
            db.setTransactionSuccessful()
            true
        } catch (_: SQLiteConstraintException) {
            false
        } finally {
            db.endTransaction()
        }
    }
}
