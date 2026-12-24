package com.smartchess.ai.data

import android.content.Context
import androidx.room.Dao
import androidx.room.Database
import androidx.room.Entity
import androidx.room.Insert
import androidx.room.PrimaryKey
import androidx.room.Query
import androidx.room.Room
import androidx.room.RoomDatabase
import kotlinx.coroutines.flow.Flow

@Entity(tableName = "saved_positions")
data class SavedPositionEntity(
    @PrimaryKey(autoGenerate = true) val id: Long = 0,
    val title: String,
    val fen: String,
    val bestMove: String,
    val scoreCp: Int,
    val depth: Int,
    val createdAt: Long = System.currentTimeMillis()
)

@Dao
interface SavedPositionDao {
    @Query("SELECT * FROM saved_positions ORDER BY createdAt DESC")
    fun observeAll(): Flow<List<SavedPositionEntity>>

    @Insert
    suspend fun insert(item: SavedPositionEntity)

    @Query("DELETE FROM saved_positions WHERE id = :id")
    suspend fun deleteById(id: Long)
}

@Database(entities = [SavedPositionEntity::class], version = 1, exportSchema = false)
abstract class ChessDatabase : RoomDatabase() {
    abstract fun savedPositionDao(): SavedPositionDao

    companion object {
        @Volatile
        private var instance: ChessDatabase? = null

        fun get(context: Context): ChessDatabase =
            instance ?: synchronized(this) {
                instance ?: Room.databaseBuilder(
                    context.applicationContext,
                    ChessDatabase::class.java,
                    "smartchess.db"
                ).build().also { instance = it }
            }
    }
}
