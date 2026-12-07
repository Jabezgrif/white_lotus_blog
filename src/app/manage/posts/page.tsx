'use client';

import { useEffect, useState } from 'react';
import { auth, db } from '@/lib/firebaseConfig';
import { collection, query, where, onSnapshot, deleteDoc, doc, getDocs, getDoc, DocumentReference } from 'firebase/firestore';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { withAuth } from '@/lib/withAuth';
import ConfirmModal from "@/app/components/ConfirmModal";
import { extractPublicId } from 'cloudinary-build-url'
import { toast } from 'react-toastify';
import Link from 'next/link';

type Post = {
  id: string;
  title: string;
  category?: string | DocumentReference;
  categoryName?: string;
  imagePath?: string;
};

function ManagePosts() {
  const [posts, setPosts] = useState<Post[]>([]);
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [showDelModal, setShowDelModal] = useState(false);
  const [postToDelete, setPostToDelete] = useState<Post | null>(null);
  const [deleting, setDeleting] = useState(false)



  useEffect(() => {
    let unsubscribePosts: (() => void) | undefined;
    let active = true;
    let revision = 0;
    const unsubscribeAuth = onAuthStateChanged(auth, (user) => {
      unsubscribePosts?.();
      revision++;
      setCurrentUser(user);
      if (user) {
        const q = query(
          collection(db, 'entry'),
          where('author.uid', '==', user.uid)
        );
        unsubscribePosts = onSnapshot(q, async (snap) => {
          const currentRevision = ++revision;
          try {
            const updatedPosts: Post[] = await Promise.all(snap.docs.map(async (postDoc) => {
              const data = postDoc.data();
              const category = data.category;
              let categoryName = typeof category === 'string' ? category : 'Uncategorized';
              if (category instanceof DocumentReference) {
                const categoryDoc = await getDoc(category);
                const name = categoryDoc.data()?.name;
                categoryName = typeof name === 'string' ? name : 'Unknown';
              }
              return {
                id: postDoc.id,
                title: typeof data.title === 'string' ? data.title : 'Untitled',
                imagePath: typeof data.imagePath === 'string' ? data.imagePath : undefined,
                category: typeof category === 'string' || category instanceof DocumentReference ? category : undefined,
                categoryName,
              };
            }));
            if (active && currentRevision === revision) setPosts(updatedPosts);
          } catch (error) {
            console.error('Failed to load post categories:', error);
          }
        });
      } else {
        setPosts([]);
      }
    });

    return () => {
      active = false;
      unsubscribePosts?.();
      unsubscribeAuth();
    };
  }, []);

  const onDeleteClick = (post: Post) => {
    setPostToDelete(post);
    setShowDelModal(true);
  };

  const handleConfirm = async () => {
    if (!postToDelete) return;

    const postId = postToDelete.id;

    try {
      setDeleting(true);
      if (!postToDelete.imagePath) throw new Error('Post has no image URL');
      const pubId = extractPublicId(postToDelete.imagePath);
      // 1. Delete image from Cloudinary
      await toast.promise(
        fetch('/api/cloudinary', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ publicId: pubId }),
        }).then(async (res) => {
          if (!res.ok) {
            const errorData = await res.json().catch(() => ({}));
            throw new Error(errorData.error || 'Failed to delete image from Cloudinary');
          }
          return res.json();
        }),
        {
          pending: 'Deleting image from Cloudinary...',
          success: 'Image deleted successfully!',
        }
      );

      // 2. Delete comments subcollection
      const commentsRef = collection(db, 'entry', postId, 'comments');
      const commentsSnap = await getDocs(commentsRef);

      const deletePromises = commentsSnap.docs.map((docSnap) => deleteDoc(docSnap.ref));
      await toast.promise(
        Promise.all(deletePromises),
        {
          pending: 'Deleting comments...',
          success: 'Comments deleted!',
        }
      );

      // 3. Delete post document
      await toast.promise(
        deleteDoc(doc(db, 'entry', postId)),
        {
          pending: 'Deleting post from Firestore...',
          success: 'Post deleted successfully!',
        }
      );

      setShowDelModal(false);
      setPostToDelete(null);

    } catch (err) {
      console.error('Deletion failed:', err);
      toast.error('Unable to delete post. Please try again.');
    } finally {
      setDeleting(false);
    }
  };



  if (!currentUser) {
    return <div className="text-center mt-20">Please log in to manage your posts.</div>;
  }
  else {
    return (
      <div className="max-w-5xl mx-auto p-6">
        <h1 className="text-2xl font-bold mb-6 text-center">Your Blog Posts</h1>

        {posts.length === 0 ? (
          <p className="text-center text-gray-600">You haven’t posted anything yet.</p>
        ) : (
          <div className="space-y-6">
            {posts.map((post) => (
              <div key={post.id} className="p-4 border rounded-md bg-white shadow">
                <h2 className="text-xl font-semibold">{post.title}</h2>
                <p className="text-sm text-gray-500 mb-2">
                  Category: <span className="font-medium">{post.categoryName}</span>
                </p>
                <Link
                  href={`/posts/edit/${post.id}`}
                  className="bg-sky-500 hover:bg-sky-700 inline-block px-4 py-2 rounded text-white"
                >
                  Edit
                </Link>
                <button
                  onClick={() => onDeleteClick(post)}
                  className="bg-red-500 hover:bg-red-700 inline-block px-4 py-2 rounded text-white ml-2"
                  disabled={deleting}
                >
                  {deleting ? "Deleting..." : "Delete"}
                </button>
              </div>
            ))}
          </div>
        )}

        <ConfirmModal
          open={showDelModal}
          message="This action cannot be undone."
          onCancel={() => {
            setShowDelModal(false);
            setPostToDelete(null);
          }}
          onConfirm={handleConfirm}
          deleting={deleting}
          title='Are you sure you want to delete this post?'
        />
      </div>
    );
  }
}

export default withAuth(ManagePosts);
