package com.example.app;

import androidx.annotation.NonNull;
import androidx.room.*;
import java.util.List;

@Database(entities = {ListeningDatabase.Signal.class, ListeningDatabase.Pending.class,
    ListeningDatabase.Page.class}, version = 1, exportSchema = false)
public abstract class ListeningDatabase extends RoomDatabase {
    @Entity(primaryKeys={"account","video"})
    public static class Signal {
        @NonNull public String account, video, json;
        public long updated;
        public Signal(@NonNull String account,@NonNull String video,@NonNull String json,long updated) {
            this.account=account; this.video=video; this.json=json; this.updated=updated;
        }
    }
    @Entity(primaryKeys={"account","id"})
    public static class Pending {
        @NonNull public String account, id, video, artist;
        public long at;
        public Pending(@NonNull String account,@NonNull String id,@NonNull String video,@NonNull String artist,long at) {
            this.account=account; this.id=id; this.video=video; this.artist=artist; this.at=at;
        }
    }
    @Entity(primaryKeys={"account","key"})
    public static class Page {
        @NonNull public String account, key, json;
        public long updated;
        public Page(@NonNull String account,@NonNull String key,@NonNull String json,long updated) {
            this.account=account; this.key=key; this.json=json; this.updated=updated;
        }
    }
    @Dao public interface Store {
        @Insert(onConflict=OnConflictStrategy.REPLACE) void save(Signal signal);
        @Insert(onConflict=OnConflictStrategy.IGNORE) void enqueue(Pending event);
        @Insert(onConflict=OnConflictStrategy.REPLACE) void cache(Page page);
        @Query("SELECT json FROM Signal WHERE account=:a AND video=:v") String signal(String a,String v);
        @Query("SELECT json FROM Signal WHERE account=:a ORDER BY updated DESC") List<String> history(String a);
        @Query("SELECT * FROM Pending WHERE account=:a ORDER BY at LIMIT 25") List<Pending> batch(String a);
        @Query("DELETE FROM Pending WHERE account=:a AND id IN (:ids)") void ack(String a,List<String> ids);
        @Query("SELECT * FROM Page WHERE account=:a AND `key`=:k") Page page(String a,String k);
        @Query("DELETE FROM Signal WHERE account=:a AND video NOT IN (SELECT video FROM Signal WHERE account=:a ORDER BY updated DESC LIMIT 150)") void trim(String a);
        @Query("DELETE FROM Pending WHERE account=:a AND (at<:cutoff OR id NOT IN (SELECT id FROM Pending WHERE account=:a ORDER BY at DESC LIMIT 300))") void prune(String a,long cutoff);
        @Query("DELETE FROM Page WHERE account=:a AND `key` NOT IN (SELECT `key` FROM Page WHERE account=:a ORDER BY updated DESC LIMIT 60)") void trimPages(String a);
        @Query("DELETE FROM Signal WHERE account=:a") void clearSignals(String a);
        @Query("DELETE FROM Page WHERE account=:a") void clearPages(String a);
        @Query("DELETE FROM Pending WHERE account=:a") void clearPending(String a);
    }
    public abstract Store store();
}
